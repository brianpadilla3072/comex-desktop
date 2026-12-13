import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  GO_ERROR_CODES, GoContractError, GO_REFERENCE_EXAMPLE,
  parseGoModels, parseGoUsage,
} from "../src/go-subscription/core.js";
import { fetchGoSnapshot } from "../src/go-subscription/client.js";
import { registerGoSubscriptionRoutes } from "../src/go-subscription/routes.js";
import { matchRoute, type RequestContext, type Route } from "../src/routes/registry.js";
import type { GoSubscriptionSnapshot } from "../src/go-subscription/core.js";

const fixtures = fileURLToPath(new URL("./fixtures/go-subscription/v1.json", import.meta.url));
const vectorSchema = z.object({
  usage: z.unknown(),
  models: z.unknown(),
  invalidUsage: z.unknown(),
  expiredKeyBody: z.unknown(),
  expectedWindows: z.array(z.enum(["rolling", "weekly", "monthly"])),
  expectedModelIds: z.array(z.string()),
  expectedHy4ReferenceCost: z.number(),
  expectedHy4Monthly: z.object({ go: z.number(), goPlus: z.number(), goTeams: z.number() }),
});
type Vectors = z.infer<typeof vectorSchema>;

async function vectors(): Promise<Vectors> {
  return vectorSchema.parse(JSON.parse(await readFile(fixtures, "utf8")) as unknown);
}

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json" },
});

/** A stub of the two upstream endpoints. Records every URL so tests can prove
 *  the cache and the "refresh on selection" behaviour without a network. */
function upstream(options: { usageStatus?: number; usageBody?: unknown; modelsStatus?: number; modelsBody?: unknown } = {}) {
  const calls: string[] = [];
  const impl: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/v1/usage")) {
      return new Response(options.usageBody === undefined ? undefined : JSON.stringify(options.usageBody), { status: options.usageStatus ?? 200 });
    }
    return new Response(options.modelsBody === undefined ? undefined : JSON.stringify(options.modelsBody), { status: options.modelsStatus ?? 200 });
  };
  return { calls, impl };
}

test("Go contract vectors: usage meters and per-model costs parse deterministically", async () => {
  const v = await vectors();
  const meters = parseGoUsage(v.usage);
  assert.deepEqual(meters.map(meter => meter.window), v.expectedWindows);
  assert.deepEqual(meters.map(meter => meter.status), ["ok", "rate-limited", "ok"]);
  assert.equal(meters[0]?.percent, 30);
  assert.equal(meters[1]?.percent, 100);

  const models = parseGoModels(v.models);
  assert.deepEqual(models.map(model => model.id), v.expectedModelIds);
  const hy4 = models.find(model => model.id === "hy4");
  assert.ok(hy4);
  assert.equal(hy4.referenceCost, v.expectedHy4ReferenceCost);
  assert.deepEqual(hy4.monthlyLimit, v.expectedHy4Monthly);
  assert.equal(hy4.context, 1048576);
  assert.equal(models.find(model => model.id === "beam-contributor")?.monthlyLimit, null);
  assert.equal(GO_REFERENCE_EXAMPLE.input, 1_000_000);
});

test("malformed upstream payloads are rejected with stable codes, never guessed", async () => {
  const v = await vectors();
  assert.throws(() => parseGoUsage(v.invalidUsage), (error: unknown) =>
    error instanceof GoContractError && error.code === GO_ERROR_CODES.invalid_usage);
  assert.throws(() => parseGoUsage({}), (error: unknown) =>
    error instanceof GoContractError && error.code === GO_ERROR_CODES.invalid_usage);
  assert.throws(() => parseGoModels({ data: [] }), (error: unknown) =>
    error instanceof GoContractError && error.code === GO_ERROR_CODES.invalid_models);
  assert.throws(() => parseGoModels({ data: "no" }), (error: unknown) =>
    error instanceof GoContractError && error.code === GO_ERROR_CODES.invalid_models);
  const clamped = parseGoUsage({ usage: { rolling: { status: "ok", percent: 140, resetsAt: "2026-01-01T00:00:00.000Z" } } });
  assert.equal(clamped[0]?.percent, 100);
});

test("fetchGoSnapshot maps 401/403/network errors and never returns the key", async () => {
  const v = await vectors();
  const ok = upstream({ usageBody: v.usage, modelsBody: v.models });
  const good = await fetchGoSnapshot({ apiKey: "sk-secret-go-key", baseUrl: "https://go.example", fetchImpl: ok.impl, now: () => 1_700_000_000_000 });
  assert.equal(good.state, "active");
  assert.equal(good.usage.length, 3);
  assert.equal(good.models.length, 4);
  assert.equal(JSON.stringify(good).includes("sk-secret-go-key"), false);
  assert.equal(ok.calls.length, 2);

  for (const [status, expected] of [[401, "invalid_key"], [403, "no_subscription"], [500, "unavailable"]] as const) {
    const stub = upstream({ usageStatus: status, modelsBody: v.models });
    const result = await fetchGoSnapshot({ apiKey: "sk-secret-go-key", baseUrl: "https://go.example", fetchImpl: stub.impl });
    assert.equal(result.state, expected);
    assert.equal(JSON.stringify(result).includes("sk-secret-go-key"), false);
  }
  const broken = await fetchGoSnapshot({ apiKey: "sk-secret-go-key", baseUrl: "https://go.example", fetchImpl: async () => { throw new Error("offline"); } });
  assert.equal(broken.state, "unavailable");

  const expired = await fetchGoSnapshot({
    apiKey: "sk-secret-go-key", baseUrl: "https://go.example",
    fetchImpl: upstream({ usageStatus: 401, usageBody: v.expiredKeyBody, modelsBody: v.models }).impl,
  });
  assert.equal(expired.state, "invalid_key");
  assert.match(expired.error ?? "", /venció/);
  assert.match(expired.error ?? "", /API keys/);
  assert.equal(JSON.stringify(expired).includes("api_key_expired"), false, "raw upstream bodies are never forwarded");
  assert.equal(JSON.stringify(expired).includes("sk-secret-go-key"), false);
});

test("GET /go-subscription is opt-in, cached, and refreshable; the key stays server-side", async () => {
  const v = await vectors();
  const stub = upstream({ usageBody: v.usage, modelsBody: v.models });
  const routes: Route[] = [];
  let clock = 1_700_000_000_000;
  registerGoSubscriptionRoutes({
    routes, jsonResponse,
    readKey: async () => new Map([["opencode-go", "sk-secret-go-key"]]),
    fetchImpl: stub.impl,
    now: () => clock,
  });
  const invoke = async (search = "") => {
    const url = new URL(`http://127.0.0.1:1/go-subscription${search}`);
    const match = matchRoute(routes, "GET", url.pathname);
    assert.ok(match);
    const response = await match.handler({ request: new Request(url), url, params: match.params } as unknown as RequestContext);
    return { status: response.status, body: await response.json() as GoSubscriptionSnapshot };
  };
  const first = await invoke();
  assert.equal(first.status, 200);
  assert.equal(first.body.state, "active");
  assert.equal(JSON.stringify(first.body).includes("sk-secret-go-key"), false);
  assert.equal(stub.calls.length, 2);

  clock += 10_000;
  const cached = await invoke();
  assert.equal(cached.body.checkedAt, first.body.checkedAt);
  assert.equal(stub.calls.length, 2, "a second read inside the TTL must not hit upstream");

  const forced = await invoke("?refresh=1");
  assert.equal(stub.calls.length, 4, "?refresh=1 forces a fresh read");
  assert.equal(forced.body.state, "active");

  const noKeyRoutes: Route[] = [];
  registerGoSubscriptionRoutes({ routes: noKeyRoutes, jsonResponse, readKey: async () => new Map(), fetchImpl: stub.impl, now: () => clock });
  const url = new URL("http://127.0.0.1:1/go-subscription");
  const noKeyMatch = matchRoute(noKeyRoutes, "GET", url.pathname);
  assert.ok(noKeyMatch);
  const noKeyResponse = await noKeyMatch.handler({ request: new Request(url), url, params: noKeyMatch.params } as unknown as RequestContext);
  const noKeyBody = await noKeyResponse.json() as GoSubscriptionSnapshot;
  assert.equal(noKeyBody.state, "no_key");
  assert.equal(stub.calls.length, 4, "no key means no upstream request at all");
});

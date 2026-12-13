// Real TS validators; no engine, filesystem-backed tasks, timers or user data.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { z } from "zod";
import { ApiError } from "../src/errors.js";
import { estimateTaskBudget, runSchema, scheduleSchema, taskInputSchema } from "../src/specialists/tasks.js";
import { ownerTaskSettings } from "../src/specialists/projects/tasks-view.js";

const UPDATE = process.env.SPECIALIST_TASK_PUBLIC_UNICODE_UPDATE_VECTORS === "1";
const DIR = new URL("../../../contracts/specialist-task-public-unicode/v1/", import.meta.url);
const ROOT = new URL("../../../", import.meta.url);
const action = z.enum(["input", "owner", "run", "budget"]);
const objectSchema = z.record(z.string(), z.unknown());
const bindingsSchema = z.array(z.string());
const budgetSchema = z.object({ prompt: z.string(), schedule: scheduleSchema });
const caseSchema = z.object({ name: z.string().min(1), action, input: z.record(z.string(), z.unknown()), expected: z.unknown() }).strict();
const vectorSchema = z.object({ schemaVersion: z.literal(1), source: z.literal("apps/server/src/specialists/tasks.ts"), cases: z.array(caseSchema).length(14) }).strict();
type Case = Omit<z.infer<typeof caseSchema>, "expected">;
const cases: Case[] = [];
const schedule = { kind: "interval" as const, everyMinutes: 60 };
const base = { name: " fixture ", prompt: " fixture prompt ", schedule };
for (const [field, max] of [["name", 120], ["prompt", 8000], ["providerID", 120], ["modelID", 200], ["workspaceId", 200], ["detail", 2000]] as const) {
  for (const length of [max, max + 1]) {
    const value = "😀".repeat(length);
    if (field === "workspaceId") {
      cases.push({ name: `${field} emoji ${length}`, action: "owner", input: { value: { workspaceId: value }, boundWorkspaceIds: [value] } });
    } else if (field === "detail") {
      cases.push({ name: `${field} emoji ${length}`, action: "run", input: { value: { at: 1234, mode: "manual", missed: 0, workspaceId: "workspace-fixture", sessionId: null, status: "ok", detail: value } } });
    } else {
      const input = field === "name" || field === "prompt"
        ? { ...base, [field]: `  ${value}  ` }
        : { ...base, model: { providerID: " provider ", modelID: " model ", [field]: `  ${value}  ` } };
      cases.push({ name: `${field} emoji ${length}`, action: "input", input: { value: input } });
    }
  }
}
cases.push({ name: "budget counts astral UTF16 units", action: "budget", input: { value: { prompt: "😀".repeat(5), schedule } } });
cases.push({ name: "budget counts mixed UTF16 units", action: "budget", input: { value: { prompt: "a😀b😀", schedule } } });

function normalize(value: unknown): unknown { return JSON.parse(JSON.stringify(value)); }
function execute(entry: Case): unknown {
  const input = entry.input;
  switch (entry.action) {
    case "input": {
      const result = taskInputSchema.safeParse(input.value);
      return result.success ? { accepted: true, data: result.data } : { accepted: false };
    }
    case "run": {
      const result = runSchema.safeParse(input.value);
      return result.success ? { accepted: true, data: result.data } : { accepted: false };
    }
    case "owner": {
      try {
        return { accepted: true, data: ownerTaskSettings(objectSchema.parse(input.value), bindingsSchema.parse(input.boundWorkspaceIds)) };
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        return { accepted: false, error: { status: error.status, code: error.code, message: error.message } };
      }
    }
    case "budget": return estimateTaskBudget(budgetSchema.parse(input.value));
  }
}
const encode = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const sha = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function provenance(vectors: string, schema: string): unknown {
  const sources = [
    "apps/server/src/specialists/tasks.ts",
    "apps/server/src/specialists/projects/tasks-view.ts",
    "apps/server/test/specialist-task-public-unicode-contract.test.ts",
    "apps/server/node_modules/zod/package.json",
    "apps/server/node_modules/zod/v4/core/checks.js",
    "apps/server/node_modules/zod/v4/core/util.js",
  ];
  const zodPackage = JSON.parse(readFileSync(new URL(sources[3], ROOT), "utf8"));
  assert.equal(zodPackage.version, "4.6.6");
  return { schemaVersion: 1, producer: "real TypeScript validators and estimateTaskBudget; JSON roundtrip normalized", zodVersion: zodPackage.version, cases: cases.length, sourceSha256: Object.fromEntries(sources.map(path => [path, sha(readFileSync(new URL(path, ROOT)))])), vectorsSha256: sha(vectors), schemaSha256: sha(schema) };
}

test("public task Unicode boundaries replay real TS and retain UTF16 budget", () => {
  const schema = encode(z.toJSONSchema(vectorSchema));
  const recorded = vectorSchema.parse({ schemaVersion: 1, source: "apps/server/src/specialists/tasks.ts", cases: cases.map(entry => ({ ...entry, expected: normalize(execute(entry)) })) });
  const vectors = encode(recorded);
  if (UPDATE) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(new URL("vectors.json", DIR), vectors);
    writeFileSync(new URL("vectors.schema.json", DIR), schema);
    writeFileSync(new URL("PROVENANCE.json", DIR), encode(provenance(vectors, schema)));
  }
  const storedText = readFileSync(new URL("vectors.json", DIR), "utf8");
  const stored = vectorSchema.parse(JSON.parse(storedText));
  assert.deepEqual(stored, recorded, "stored expected must equal real TS output");
  assert.equal(readFileSync(new URL("vectors.schema.json", DIR), "utf8"), schema);
  assert.deepEqual(JSON.parse(readFileSync(new URL("PROVENANCE.json", DIR), "utf8")), provenance(storedText, schema));
});

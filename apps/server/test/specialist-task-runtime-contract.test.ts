// Executable source of the F5a.1 vectors: REAL scheduler.ts, tasks.ts and SQLite store.
// Only the clock and local engine transport are controlled. Never record expectations in Rust.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { z } from "zod";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ApiError } from "../src/errors.js";
import { applicationInput, specialistDirectory, specialistStore } from "../src/specialists/store.js";
import { listRuns, listTasks, runSchema, taskSchema } from "../src/specialists/tasks.js";
import { createSpecialistScheduler } from "../src/specialists/scheduler.js";
import type { ServerConfig } from "../src/types.js";

const SCRATCH = process.env.OPENWORK_TASK_RUNTIME_SCRATCH ?? "/tmp/opencode/rust-f5a-runtime";
const URL_VECTORS = new URL("../../../contracts/specialist-task-runtime/v1/manual.json", import.meta.url);
const UPDATE = process.env.SPECIALIST_TASK_RUNTIME_UPDATE_VECTORS === "1";
const NOW = 1_767_268_800_000;
const TASK_ID = "task_11111111-1111-4111-8111-111111111111";
type Obj = Record<string, unknown>;
// Validate the recorded boundary instead of trusting a JSON.parse cast. Task/run shapes are
// the production schemas; only the runtime scenario/trace envelope is defined here.
const inputSchema = z.object({
  mode: z.enum(["manual", "dry-run"]),
  task: taskSchema.strict().nullable(),
  projects: z.array(z.object({ workspaceId: z.string().min(1), live: z.boolean() }).strict()),
  applicationExists: z.boolean(),
  response: z.enum(["envelope", "bare", "missing-id", "empty-id", "unicode-id", "null-envelope", "204"]),
  failAt: z.string().nullable(),
  failure: z.enum(["http", "throw"]),
  stopped: z.boolean(), readOnly: z.boolean(), enabled: z.boolean(), legacy: z.boolean(),
}).strict();
const snapshotSchema = z.object({
  tasks: z.array(taskSchema.strict()), runs: z.array(runSchema.strict()),
  evidence: z.record(z.string(), runSchema.strict()),
}).strict();
const expectedSchema = z.object({
  result: z.union([
    z.object({ ok: z.union([
      z.object({ ok: z.literal(true), sessionId: z.string().optional(), workspaceId: z.string().optional() }).strict(),
      z.object({ ok: z.literal(false), detail: z.string() }).strict(),
    ]) }).strict(),
    z.object({ apiError: z.object({ status: z.number().int(), code: z.string(), message: z.string() }).strict() }).strict(),
  ]),
  trace: z.array(z.object({ workspaceId: z.string(), path: z.string(),
    body: z.record(z.string(), z.unknown()), state: snapshotSchema }).strict()),
  state: snapshotSchema, unchanged: z.boolean(),
}).strict();
const caseSchema = z.object({ name: z.string().min(1), input: inputSchema, expected: expectedSchema }).strict();
const vectorSchema = z.object({ schemaVersion: z.literal(1),
  source: z.literal("apps/server/src/specialists/scheduler.ts"), cases: z.array(caseSchema).min(1),
}).strict();
type Input = z.infer<typeof inputSchema>;
type Case = { name: string; input: Input; expected?: unknown };
function task(patch: Obj = {}): z.infer<typeof taskSchema> {
  return taskSchema.parse({
    id: TASK_ID, name: "Informe local", prompt: "Revisar evidencia local.",
    schedule: { kind: "interval", everyMinutes: 20 }, model: null,
    enabled: true, catchUp: true, workspaceId: null, permissionMode: "manual", isolation: false,
    createdAt: NOW - 1000, updatedAt: NOW - 1000, nextRunAt: NOW + 1_200_000,
    lastRunAt: null, lastStatus: null, runs: 0, running: null, ...patch,
  });
}
const running = { workspaceId: "w-a", sessionId: "ses_old", startedAt: NOW - 100, mode: "manual", missed: 0, evidencePath: null, skippedLogged: false, isolationId: null };
const pinned = { providerID: "local", modelID: "fixture-model" };
const base: Input = { mode: "manual", task: task(), projects: [{ workspaceId: "w-a", live: true }], applicationExists: true, response: "envelope", failAt: null, failure: "http", stopped: false, readOnly: false, enabled: true, legacy: false };
const cases: Case[] = [];
function add(name: string, patch: Partial<Input>) { cases.push({ name, input: { ...base, ...patch } }); }
add("manual envelope", {});
add("manual bare pinned model", { task: task({ model: pinned }), response: "bare" });
add("manual paused preserves schedule", { task: task({ enabled: false }) });
add("manual explicit workspace after stale binding", { task: task({ workspaceId: "w-b" }), projects: [{ workspaceId: "w-a", live: false }, { workspaceId: "w-b", live: true }] });
add("manual first live project", { projects: [{ workspaceId: "w-stale", live: false }, { workspaceId: "w-b", live: true }, { workspaceId: "w-a", live: true }] });
add("application missing", { applicationExists: false });
add("task missing", { task: null });
add("manual running rejected before effects", { task: task({ running, runs: 1, lastStatus: "running" }) });
add("manual no workspace enabled backoff", { projects: [] });
add("manual no workspace paused keeps nextRunAt", { projects: [], task: task({ enabled: false }) });
add("manual pinned missing workspace never falls back", { task: task({ workspaceId: "w-gone" }) });
add("manual create transport HTTP failure", { failAt: "/session" });
add("manual create transport exception", { failAt: "/session", failure: "throw" });
add("manual model failure stops prompt", { task: task({ model: pinned }), failAt: "/session/ses_fixture/model" });
add("manual prompt HTTP failure", { failAt: "/session/ses_fixture/prompt" });
add("manual once dispatch failure retains nextRunAt", { task: task({ schedule: { kind: "once", at: NOW + 60_000 }, nextRunAt: NOW + 60_000 }), failAt: "/session/ses_fixture/prompt" });
add("manual missing id leaves evidence and failed log", { response: "missing-id" });
add("manual 204 create has no id", { response: "204" });
add("manual empty id skips model and identify", { task: task({ model: pinned }), response: "empty-id" });
add("manual unicode id path component", { task: task({ model: pinned }), response: "unicode-id" });
add("manual null envelope has no id", { response: "null-envelope" });
add("manual stopped rejects transport after claim", { stopped: true });
add("manual readOnly rejects transport after claim", { readOnly: true });
add("manual disabled feature rejects transport after claim", { enabled: false });
add("manual legacy evidence directory", { legacy: true });
add("dry run pinned model while task running", { mode: "dry-run", task: task({ model: pinned, running, runs: 1, lastStatus: "running" }) });
add("dry run bare", { mode: "dry-run", response: "bare" });
add("dry run no workspace error", { mode: "dry-run", projects: [] });
add("dry run explicit missing workspace error", { mode: "dry-run", task: task({ workspaceId: "w-gone" }) });
add("dry run task missing", { mode: "dry-run", task: null });
add("dry run missing application", { mode: "dry-run", applicationExists: false });
add("dry run missing session id", { mode: "dry-run", response: "missing-id" });
add("dry run empty id stops before model", { mode: "dry-run", task: task({ model: pinned }), response: "empty-id" });
add("dry run unicode id path component", { mode: "dry-run", task: task({ model: pinned }), response: "unicode-id" });
add("dry run null envelope has no id", { mode: "dry-run", response: "null-envelope" });
add("dry run transport exception", { mode: "dry-run", failAt: "/session", failure: "throw" });
add("dry run model failure", { mode: "dry-run", task: task({ model: pinned }), failAt: "/session/ses_fixture/model" });
add("dry run prompt failure", { mode: "dry-run", failAt: "/session/ses_fixture/prompt" });
add("dry run readOnly", { mode: "dry-run", readOnly: true });

async function files(root: string, prefix = ""): Promise<Obj> {
  const found: Obj = {};
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(found, await files(join(root, entry.name), name));
    else if (entry.name.endsWith(".json")) found[name] = JSON.parse(await readFile(join(root, entry.name), "utf8"));
  }
  return found;
}
async function run(input: Input, index: number): Promise<unknown> {
  const root = join(SCRATCH, `case-${index}`);
  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  // Minimal host context: scheduler uses only these config fields. No production config is read.
  const config = { configPath: join(root, "server.json"), port: 4721, token: "fixture-local-token", readOnly: input.readOnly, workspaces: input.projects.filter(p => p.live).map(p => ({ id: p.workspaceId, path: join(root, p.workspaceId) })) } as ServerConfig;
  const store = await specialistStore(config);
  const app = store.create(applicationInput.parse({ userName: "Fixture", name: "Runtime fixture", specialty: "local", template: "custom" }), { agents: 0, skills: 0 });
  for (const project of input.projects) {
    const path = join(root, project.workspaceId);
    await mkdir(join(path, input.legacy ? "comex" : "proyecto"), { recursive: true });
    store.bind(project.workspaceId, app.id, path);
  }
  const dir = join(specialistDirectory(config), app.id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "tasks.json"), JSON.stringify(input.task === null ? [] : [input.task], null, 2));
  async function snapshot() {
    const evidence: Obj = {};
    for (const project of input.projects) {
      for (const [name, data] of Object.entries(await files(join(root, project.workspaceId)))) evidence[`${project.workspaceId}/${name}`] = data;
    }
    return { tasks: await listTasks(config, app.id), runs: await listRuns(config, app.id, TASK_ID), evidence };
  }
  const beforeBytes = await readFile(join(dir, "tasks.json"), "utf8");
  const before = await snapshot();
  const trace: unknown[] = [];
  const scheduler = await createSpecialistScheduler(config, async request => {
    const url = new URL(request.url);
    const match = /^\/workspace\/([^/]+)\/opencode2\/api(.*)$/.exec(url.pathname);
    assert.ok(match);
    const workspaceId = decodeURIComponent(match[1]);
    const path = match[2];
    const state = await snapshot();
    if (input.mode === "manual" && path === "/session") {
      const claimed = state.tasks.find(task => task.id === TASK_ID);
      assert.equal(claimed?.running?.startedAt, NOW, "claim must precede createSession");
      assert.equal(state.runs[0]?.status, "dispatched", "attempt log must precede createSession");
    }
    trace.push({ workspaceId, path, body: await request.json(), state });
    assert.equal(request.headers.get("x-openwork-task-recovery"), "off");
    if (input.failAt === path) {
      if (input.failure === "throw") throw new Error("local transport exception");
      return new Response("fixture failure", { status: 503 });
    }
    if (path !== "/session") return new Response(null, { status: 204 });
    if (input.response === "204") return new Response(null, { status: 204 });
    if (input.response === "null-envelope") return Response.json({ data: null });
    const data = input.response === "missing-id" ? { unexpected: true }
      : { id: input.response === "empty-id" ? "" : input.response === "unicode-id" ? "ses_á/🙂 ?#" : "ses_fixture" };
    return Response.json(input.response === "envelope" ? { data } : data);
  });
  if (input.stopped) await scheduler.stop();
  try {
    let result: unknown;
    try { result = { ok: await (input.mode === "manual" ? scheduler.trigger : scheduler.dryRun)(input.applicationExists ? app.id : "app_00000000-0000-4000-8000-000000000000", TASK_ID) }; }
    catch (error) {
      if (!(error instanceof ApiError)) throw error;
      result = { apiError: { status: error.status, code: error.code, message: error.message } };
    }
    const state = await snapshot();
    const unchanged = beforeBytes === await readFile(join(dir, "tasks.json"), "utf8") && JSON.stringify(before.runs) === JSON.stringify(state.runs) && JSON.stringify(before.evidence) === JSON.stringify(state.evidence);
    if (input.mode === "dry-run") assert.ok(unchanged, "dry-run must not write tasks/log/evidence");
    return { result, trace, state, unchanged };
  } finally { await scheduler.stop(); await rm(root, { recursive: true, force: true }); }
}

test("runtime vectors execute the real TS scheduler and pin every transport boundary", async () => {
  const envKeys = ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OPENWORK_ENV_STORE", "DEN_FEATURE_SCHEDULED_TASKS", "DEN_FEATURE_TASK_ISOLATION_REVIEW", "TZ"] as const;
  const oldEnv = new Map(envKeys.map(k => [k, process.env[k]]));
  const oldNow = Date.now;
  await mkdir(SCRATCH, { recursive: true });
  process.env.HOME = join(SCRATCH, "home");
  process.env.XDG_CONFIG_HOME = join(SCRATCH, "config");
  process.env.XDG_DATA_HOME = join(SCRATCH, "data");
  process.env.XDG_STATE_HOME = join(SCRATCH, "state");
  process.env.XDG_CACHE_HOME = join(SCRATCH, "cache");
  process.env.OPENWORK_ENV_STORE = join(SCRATCH, "env.json");
  process.env.DEN_FEATURE_TASK_ISOLATION_REVIEW = "false";
  process.env.TZ = "UTC";
  Date.now = () => NOW;
  try {
    // Keep the raw recorded values: parsing runSchema would add defaults to evidence records.
    const stored: { schemaVersion: number; source: string; cases: Case[] } = UPDATE
      ? { schemaVersion: 1, source: "apps/server/src/specialists/scheduler.ts", cases: [] }
      : JSON.parse(await readFile(URL_VECTORS, "utf8"));
    if (!UPDATE) {
      vectorSchema.parse(stored);
      assert.deepEqual(JSON.parse(await readFile(new URL("manual.schema.json", URL_VECTORS), "utf8")), z.toJSONSchema(vectorSchema));
      const provenance = z.object({
        schemaVersion: z.literal(1), generator: z.literal("apps/server/test/specialist-task-runtime-contract.test.ts"),
        command: z.string(), source: z.literal("apps/server/src/specialists/scheduler.ts"),
        sourcesSha256: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)),
        vectorsSha256: z.string().regex(/^[a-f0-9]{64}$/),
      }).strict().parse(JSON.parse(await readFile(new URL("PROVENANCE.json", URL_VECTORS), "utf8")));
      assert.equal(provenance.vectorsSha256, createHash("sha256").update(await readFile(URL_VECTORS)).digest("hex"));
      for (const [path, sha] of Object.entries(provenance.sourcesSha256)) {
        assert.equal(createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex"), sha, `source drift: ${path}; record real TS again`);
      }
    }
    if (!UPDATE) assert.equal(stored.cases.length, cases.length);
    for (const [index, entry] of cases.entries()) {
      process.env.DEN_FEATURE_SCHEDULED_TASKS = entry.input.enabled ? "true" : "false";
      const actual = await run(inputSchema.parse(entry.input), index);
      expectedSchema.parse(actual);
      if (UPDATE) stored.cases.push({ ...entry, expected: actual });
      else {
        assert.equal(stored.cases[index].name, entry.name);
        assert.deepEqual(stored.cases[index].input, entry.input, `${entry.name}: input drift`);
        assert.deepEqual(actual, stored.cases[index].expected, entry.name);
      }
    }
    if (UPDATE) {
      vectorSchema.parse(stored);
      await writeFile(URL_VECTORS, `${JSON.stringify(stored, null, 2)}\n`);
      await writeFile(new URL("manual.schema.json", URL_VECTORS), `${JSON.stringify(z.toJSONSchema(vectorSchema), null, 2)}\n`);
      const hashes: Record<string, string> = {};
      for (const path of ["../src/specialists/scheduler.ts", "../src/specialists/tasks.ts", "../src/specialists/store.ts", "specialist-task-runtime-contract.test.ts"]) {
        hashes[path] = createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex");
      }
      await writeFile(new URL("PROVENANCE.json", URL_VECTORS), `${JSON.stringify({
        schemaVersion: 1, generator: "apps/server/test/specialist-task-runtime-contract.test.ts",
        command: "SPECIALIST_TASK_RUNTIME_UPDATE_VECTORS=1 bun test apps/server/test/specialist-task-runtime-contract.test.ts",
        source: stored.source, sourcesSha256: hashes,
        vectorsSha256: createHash("sha256").update(await readFile(URL_VECTORS)).digest("hex"),
      }, null, 2)}\n`);
    }
  } finally {
    Date.now = oldNow;
    for (const [key, value] of oldEnv) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

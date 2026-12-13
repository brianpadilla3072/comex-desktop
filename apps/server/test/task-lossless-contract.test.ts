// Record exclusively from the production TS schemas. No servers, timers or user files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { z } from "zod";
import { scheduleSchema, taskInputSchema, taskOwnerSettingsSchema, taskSchema, runSchema } from "../src/specialists/tasks.js";
import { canonicalSchedulerJson } from "../src/specialists/scheduler-control-protocol.js";

const UPDATE = process.env.TASK_LOSSLESS_UPDATE_VECTORS === "1";
const VECTORS = new URL("../../../contracts/task-lossless/v1/vectors.json", import.meta.url);
const SOURCE = "apps/server/src/specialists/tasks.ts";
const GENERATOR = "apps/server/test/task-lossless-contract.test.ts";
const schemas = { input: taskInputSchema, partial: taskInputSchema.partial(), owner: taskOwnerSettingsSchema, schedule: scheduleSchema, task: taskSchema, run: runSchema, string: z.string() };
const actionSchema = z.enum(["input", "partial", "owner", "schedule", "task", "run", "string"]);
type Action = z.infer<typeof actionSchema>;
const domainActions: Action[] = ["input", "partial", "owner", "schedule", "task", "run"];
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const expectedSchema = z.discriminatedUnion("accepted", [
  z.object({ accepted: z.literal(false) }).strict(),
  z.object({ accepted: z.literal(true), json: z.string(), canonical: z.string(), hash: digestSchema,
    string: z.object({ utf16: z.number().int(), codePoints: z.number().int(), utf8Bytes: z.number().int() }).strict().optional(),
  }).strict(),
]);
const caseSchema = z.object({ name: z.string(), action: actionSchema, input: z.object({ text: z.string() }).strict(), expected: expectedSchema }).strict();
const envelopeSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), cases: z.array(caseSchema).min(1) }).strict();
type Entry = Omit<z.infer<typeof caseSchema>, "expected">;
const cases: Entry[] = [];
function raw(name: string, action: Action, text: string): void { cases.push({ name, action, input: { text } }); }
function add(name: string, action: Action, value: unknown): void {
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error("Unserializable fixture");
  raw(name, action, text);
}
const input = { name: "Nombre", prompt: "Prompt", schedule: { kind: "interval", everyMinutes: 20 } };
const task = { id: "task_fixture", ...input, enabled: true, createdAt: 1000.25, updatedAt: 2000, nextRunAt: null, lastRunAt: null, lastStatus: null, runs: 0, running: null };
const running = { workspaceId: "w", sessionId: null, startedAt: 1000, mode: "manual", missed: 0 };
const run = { at: 1000, mode: "manual", missed: 0, workspaceId: "w", sessionId: null, status: "ok", detail: null };
add("input defaults", "input", input);
add("partial empty", "partial", {});
add("owner empty", "owner", {});
add("task defaults", "task", task);
add("run defaults", "run", run);
add("task running defaults", "task", { ...task, running });
for (const [label, text] of [
  ["high", "\ud800"], ["low", "\udfff"], ["pair", "😀"], ["replacement", "�"],
  ["literal backslash", "\\ud800"], ["mixed", "a\ud800😀\udfffz"], ["whitespace", "\ufeff\u00a0\ud800\u3000"],
]) {
  add(`measure ${label}`, "string", text);
  for (const field of ["name", "prompt"]) add(`input ${field} ${label}`, "input", { ...input, [field]: text });
  for (const field of ["providerID", "modelID"]) add(`model ${field} ${label}`, "input", { ...input, model: { providerID: "p", modelID: "m", [field]: text } });
  add(`owner workspace ${label}`, "owner", { workspaceId: text });
  for (const field of ["id", "name", "prompt", "workspaceId"]) add(`task ${field} ${label}`, "task", { ...task, [field]: text });
  for (const field of ["workspaceId", "sessionId", "evidencePath", "isolationId"]) add(`running ${field} ${label}`, "task", { ...task, running: { ...running, [field]: text } });
  for (const field of ["workspaceId", "sessionId", "detail", "isolationId"]) add(`run ${field} ${label}`, "run", { ...run, [field]: text });
}
for (const [label, text] of [["emoji", "😀"], ["high", "\ud800"], ["pair mixed", "a😀\udfff"]]) {
  for (const length of [119, 120, 121]) add(`name bound ${label} ${length}`, "input", { ...input, name: text.repeat(length) });
  for (const length of [199, 200, 201]) {
    add(`owner bound ${label} ${length}`, "owner", { workspaceId: text.repeat(length) });
    add(`model bound ${label} ${length}`, "input", { ...input, model: { providerID: "p", modelID: text.repeat(length) } });
  }
}
for (const [label, text] of [["emoji", "😀"], ["high", "\ud800"]]) {
  for (const length of [7999, 8000, 8001]) add(`prompt bound ${label} ${length}`, "input", { ...input, prompt: text.repeat(length) });
  for (const length of [1999, 2000, 2001]) add(`detail bound ${label} ${length}`, "run", { ...run, detail: text.repeat(length) });
}
for (const text of ["", " \t\ufeff\u3000 ", "\u0085", "\u200b", " \ud800 "]) {
  add(`trim name ${JSON.stringify(text)}`, "input", { ...input, name: text });
  add(`owner no trim ${JSON.stringify(text)}`, "owner", { workspaceId: text });
}
const unknownFields: [string, Record<string, unknown>][] = [["ASCII", { unused: 1 }], ["surrogate key", { "\ud800": "\udfff" }], ["proto", Object.fromEntries([["__proto__", { x: 1 }]])]];
for (const [label, extra] of unknownFields) {
  add(`strip input ${label}`, "input", { ...input, ...extra });
  add(`strip partial ${label}`, "partial", extra);
  add(`strip owner ${label}`, "owner", extra);
  add(`strip task ${label}`, "task", { ...task, ...extra });
  add(`strip run ${label}`, "run", { ...run, ...extra });
  add(`strip schedule ${label}`, "schedule", { ...input.schedule, ...extra });
  add(`strict model ${label}`, "input", { ...input, model: { providerID: "p", modelID: "m", ...extra } });
}
for (const value of [null, true, [], "x", 3]) {
  for (const action of domainActions) add(`bad root ${action} ${JSON.stringify(value)}`, action, value);
}
for (const value of [null, 0, "", false]) {
  add(`bad name ${JSON.stringify(value)}`, "input", { ...input, name: value });
  add(`bad prompt ${JSON.stringify(value)}`, "input", { ...input, prompt: value });
  add(`bad catchUp ${JSON.stringify(value)}`, "input", { ...input, catchUp: value });
  add(`bad owner permission ${JSON.stringify(value)}`, "owner", { permissionMode: value });
}
add("input explicit null model", "input", { ...input, model: null });
add("partial enabled stripped", "partial", { enabled: true });
add("input owner fields stripped", "input", { ...input, workspaceId: "\ud800", permissionMode: "auto", isolation: false });
add("owner explicit null workspace", "owner", { workspaceId: null });
add("owner complete", "owner", { workspaceId: " w ", permissionMode: "manual", isolation: false });
for (const schedule of [{ kind: "daily", hour: 23, minute: 59 }, { kind: "weekly", daysOfWeek: [6, 0], hour: 1, minute: 2 }, { kind: "monthly", dayOfMonth: 31, hour: 4, minute: 5 }, { kind: "once", at: Number.MAX_SAFE_INTEGER }, { kind: "weekly", daysOfWeek: [0, 0], hour: 0, minute: 0 }, { kind: "once", at: Number.MAX_SAFE_INTEGER + 1 }]) add(`schedule ${JSON.stringify(schedule)}`, "schedule", schedule);
for (const field of ["createdAt", "updatedAt", "nextRunAt", "lastRunAt", "runs"]) {
  const text = JSON.stringify({ ...task, [field]: "__overflow__" }).replace('"__overflow__"', '1e400');
  raw(`task overflow ${field}`, "task", text);
}
for (const field of ["at", "missed", "finishedAt"]) raw(`run overflow ${field}`, "run", JSON.stringify({ ...run, [field]: "__overflow__" }).replace('"__overflow__"', '1e400'));
raw("unknown overflow stripped", "input", JSON.stringify(input).replace(/}$/, ',"unused":1e400}'));
raw("schedule unknown overflow stripped", "schedule", '{"kind":"once","at":0,"unused":1e400}');
raw("input duplicate surrogate last", "input", '{"name":"n","prompt":"first","prompt":"\\ud800","schedule":{"kind":"once","at":0}}');
raw("input malformed overwrite", "input", '{"name":"n","prompt":"\\q","prompt":"p","schedule":{"kind":"once","at":0}}');
raw("unknown surrogate key stripped", "input", '{"name":"n","prompt":"p","schedule":{"kind":"once","at":0},"\\ud800":1}');

function execute(entry: Entry): z.infer<typeof expectedSchema> {
  let value: unknown;
  try { value = JSON.parse(entry.input.text); }
  catch (error) { if (!(error instanceof SyntaxError)) throw error; return { accepted: false }; }
  const parsed = schemas[entry.action].safeParse(value);
  if (!parsed.success) return { accepted: false };
  const json = JSON.stringify(parsed.data);
  if (json === undefined) throw new Error("Unexpected undefined schema output");
  const canonical = canonicalSchedulerJson(parsed.data);
  return { accepted: true, json, canonical, hash: createHash("sha256").update(canonical).digest("hex"),
    ...(entry.action === "string" && typeof parsed.data === "string" ? { string: { utf16: parsed.data.length, codePoints: [...parsed.data].length, utf8Bytes: Buffer.byteLength(parsed.data, "utf8") } } : {}),
  };
}
const sources = ["task-lossless-contract.test.ts", "../src/specialists/tasks.ts", "../src/specialists/scheduler-control-protocol.ts", "../node_modules/zod/package.json", "../node_modules/zod/v4/core/checks.js", "../node_modules/zod/v4/core/util.js", "../node_modules/zod/v4/core/schemas.js"];
async function sourceHashes(): Promise<Record<string, string>> { return Object.fromEntries(await Promise.all(sources.map(async path => [path, createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex")]))); }
test("task schemas lossless oracle from real TS", async () => {
  assert.equal(new Set(cases.map(entry => entry.name)).size, cases.length);
  const actual = { schemaVersion: 1, source: SOURCE, cases: cases.map(entry => ({ ...entry, expected: execute(entry) })) };
  envelopeSchema.parse(actual);
  const schema = z.toJSONSchema(envelopeSchema);
  const zodVersion = z.object({ version: z.literal("4.6.6") }).parse(JSON.parse(await readFile(new URL("../node_modules/zod/package.json", import.meta.url), "utf8"))).version;
  const provenanceSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), generator: z.literal(GENERATOR), zodVersion: z.literal(zodVersion), sourcesSha256: z.record(z.string(), digestSchema), vectorsSha256: digestSchema }).strict();
  if (UPDATE) {
    await mkdir(new URL(".", VECTORS), { recursive: true });
    await writeFile(VECTORS, `${JSON.stringify(actual, null, 2)}\n`);
    await writeFile(new URL("vectors.schema.json", VECTORS), `${JSON.stringify(schema, null, 2)}\n`);
    await writeFile(new URL("PROVENANCE.json", VECTORS), `${JSON.stringify(provenanceSchema.parse({ schemaVersion: 1, source: SOURCE, generator: GENERATOR, zodVersion, sourcesSha256: await sourceHashes(), vectorsSha256: createHash("sha256").update(await readFile(VECTORS)).digest("hex") }), null, 2)}\n`);
  } else {
    assert.deepEqual(envelopeSchema.parse(JSON.parse(await readFile(VECTORS, "utf8"))), actual);
    assert.deepEqual(JSON.parse(await readFile(new URL("vectors.schema.json", VECTORS), "utf8")), schema);
    const provenance = provenanceSchema.parse(JSON.parse(await readFile(new URL("PROVENANCE.json", VECTORS), "utf8")));
    assert.deepEqual(provenance.sourcesSha256, await sourceHashes());
    assert.equal(provenance.vectorsSha256, createHash("sha256").update(await readFile(VECTORS)).digest("hex"));
  }
  console.log(`Lossless task schemas: ${actual.cases.length} real TS cases, ${actual.cases.filter(entry => entry.expected.accepted).length} accepted; no exclusions`);
});

test("altered schema oracle hash is detected", () => {
  const actual = execute(cases[0]);
  assert.ok(actual.accepted);
  assert.throws(() => assert.deepEqual(actual, { ...actual, hash: "0".repeat(64) }), assert.AssertionError);
});

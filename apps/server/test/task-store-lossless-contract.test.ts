// Oracle of the production file store. Root alone records/replays these vectors.
// JSON business values remain text in the outer contract, including UTF16 lone units.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { ApiError } from "../src/errors.js";
import {
  appendRun, createTask, deleteTask, finishRun, identifyRun, isolateRun, listRuns,
  listTasks, patchTask, runSchema, updateTask, type SpecialistTaskRun,
} from "../src/specialists/tasks.js";

const UPDATE = process.env.TASK_STORE_LOSSLESS_UPDATE_VECTORS === "1";
const VECTORS = new URL("../../../contracts/task-store-lossless/v1/vectors.json", import.meta.url);
const SOURCE = "apps/server/src/specialists/tasks.ts";
const GENERATOR = "apps/server/test/task-store-lossless-contract.test.ts";
const NOW = 1_767_268_800_000;
const APP = "app_11111111-1111-4111-8111-111111111111";
const TASK = "task_11111111-1111-4111-8111-111111111111";
const OTHER = "task_22222222-2222-4222-8222-222222222222";
const time = { now: z.number().int().optional() };
const pathSchema = z.string().regex(/^(?:tasks\.json|tasks\/task_[0-9a-f-]{36}\.json)$/);
const stepSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pretty"), inputText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("seed"), path: pathSchema, text: z.string(), ...time }).strict(),
  z.object({ action: z.literal("seedBytes"), path: pathSchema, dataBase64: z.string(), ...time }).strict(),
  z.object({ action: z.literal("list"), ...time }).strict(),
  z.object({ action: z.literal("reload"), ...time }).strict(),
  z.object({ action: z.literal("create"), inputText: z.string(), enabled: z.boolean().optional(), ownerText: z.string().optional(), ...time }).strict(),
  z.object({ action: z.literal("update"), taskIdText: z.string(), inputText: z.string(), ownerText: z.string().optional(), ...time }).strict(),
  z.object({ action: z.literal("delete"), taskIdText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("patch"), taskIdText: z.string(), patchText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("listRuns"), taskIdText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("append"), taskIdText: z.string(), runText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("identify"), taskIdText: z.string(), at: z.number(), sessionIdText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("isolate"), taskIdText: z.string(), at: z.number(), isolationIdText: z.string(), ...time }).strict(),
  z.object({ action: z.literal("finish"), taskIdText: z.string(), at: z.number(), patchText: z.string(), ...time }).strict(),
]);
const errorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("api"), status: z.number().int(), code: z.string(), message: z.string() }).strict(),
  z.object({ kind: z.literal("io"), name: z.string(), code: z.string() }).strict(),
  z.object({ kind: z.literal("zod"), issuesJson: z.string() }).strict(),
]);
const snapshotSchema = z.object({ path: z.string(), text: z.string(), dataBase64: z.string() }).strict();
const outcomeSchema = z.object({ resultJson: z.string().nullable(), error: errorSchema.nullable(), files: z.array(snapshotSchema) }).strict();
const caseSchema = z.object({ name: z.string().min(1), steps: z.array(stepSchema).min(1), expected: z.object({ steps: z.array(outcomeSchema).min(1) }).strict() }).strict();
const envelopeSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), cases: z.array(caseSchema).min(1) }).strict();
type Step = z.infer<typeof stepSchema>;
type Entry = { name: string; steps: Step[] };
type Outcome = z.infer<typeof outcomeSchema>;
const cases: Entry[] = [];
function json(value: unknown): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error("Unserializable fixture");
  return encoded;
}
function add(name: string, ...steps: Step[]): void { cases.push({ name, steps }); }
function seed(value: unknown): Step { return { action: "seed", path: "tasks.json", text: json(value) }; }
function seedRuns(value: unknown, taskId = TASK): Step { return { action: "seed", path: `tasks/${taskId}.json`, text: json(value) }; }
function input(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: "Nombre", prompt: "Prompt", schedule: { kind: "interval", everyMinutes: 20 }, ...extra };
}
function task(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: TASK, ...input(), enabled: true, createdAt: NOW - 1000.25, updatedAt: NOW - 0.5,
    nextRunAt: NOW + 5000, lastRunAt: null, lastStatus: null, runs: 0, running: null, ...extra };
}
function run(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { at: 1.25, mode: "manual", missed: 0, workspaceId: "w", sessionId: null, status: "dispatched", detail: null, ...extra };
}
function create(extra: Record<string, unknown> = {}, enabled?: boolean, owner?: unknown): Step {
  return { action: "create", inputText: json(input(extra)), ...(enabled === undefined ? {} : { enabled }), ...(owner === undefined ? {} : { ownerText: json(owner) }) };
}
function update(taskId: string, patch: unknown, owner?: unknown): Step {
  return { action: "update", taskIdText: json(taskId), inputText: json(patch), ...(owner === undefined ? {} : { ownerText: json(owner) }) };
}
function append(value: unknown, taskId = TASK): Step { return { action: "append", taskIdText: json(taskId), runText: json(value) }; }
const list: Step = { action: "list" };
const reload: Step = { action: "reload" };
const strings: [string, string][] = [["high", "\ud800"], ["low", "\udfff"], ["pair", "😀"], ["replacement", "�"], ["literal backslash", "\\ud800"]];
add("missing files list and run history", list, { action: "listRuns", taskIdText: json(TASK) });
add("create reload update delete complete lifecycle", create(), reload, update("$0", { prompt: " edit " }), reload, { action: "delete", taskIdText: json("$0") }, reload);
add("created run log identity references and deletion", create(), append(run(), "$0"), { action: "identify", taskIdText: json("$0"), at: 1.25, sessionIdText: '"session"' }, { action: "delete", taskIdText: json("$0") }, reload);
add("generated id counter advances only on success", create(), create(), create({ name: "Second" }), reload);
add("paused creation owner defaults and reenable", create({}, false), reload, update("$0", { enabled: true }), update("$0", { enabled: false }), reload);
add("owner settings on create and update", create({}, true, { workspaceId: " w ", permissionMode: "auto", isolation: false }), update("$0", {}, { workspaceId: null, permissionMode: "manual", isolation: true }), reload);
add("task id business value never normalized", create({ name: TASK, prompt: TASK }, true, { workspaceId: TASK }), reload);
for (const [label, value] of strings) {
  for (const field of ["name", "prompt"]) add(`create ${field} ${label} survives CRUD`, create({ [field]: value }), reload, update("$0", { catchUp: false }), reload, { action: "delete", taskIdText: json("$0") });
  for (const field of ["providerID", "modelID"]) add(`model ${field} ${label} survives rewrite`, create({ model: { providerID: "p", modelID: "m", [field]: value } }), update("$0", { enabled: false }), reload);
  add(`owner workspace ${label}`, create({}, true, { workspaceId: value }), update("$0", {}, { workspaceId: `${value}x` }), reload);
  add(`existing sibling ${label} preserved by create update delete`, seed([task({ prompt: value, name: "Existing" })]), create(), update("$0", { prompt: "Changed" }), { action: "delete", taskIdText: json("$0") }, reload);
  add(`persisted task id ${label} listable then delete partial 404`, seed([task({ id: value })]), list, { action: "delete", taskIdText: json(value) }, reload);
  for (const field of ["workspaceId", "sessionId", "detail", "isolationId"]) add(`run ${field} ${label} append reread`, append(run({ [field]: value })), { action: "listRuns", taskIdText: json(TASK) });
  add(`identify isolate finish ${label}`, append(run()), { action: "identify", taskIdText: json(TASK), at: 1.25, sessionIdText: json(value) }, { action: "isolate", taskIdText: json(TASK), at: 1.25, isolationIdText: json(value) }, { action: "finish", taskIdText: json(TASK), at: 1.25, patchText: json({ status: "ok", detail: value }) }, { action: "listRuns", taskIdText: json(TASK) });
  add(`running task ${label} patch and delete guard`, seed([task({ running: { workspaceId: value, sessionId: value, startedAt: 1.25, mode: "manual", missed: 0, evidencePath: value, isolationId: value } })]), { action: "patch", taskIdText: json(TASK), patchText: json({ prompt: value, runs: 1, lastStatus: "running" }) }, { action: "delete", taskIdText: json(TASK) }, reload);
}
for (const value of [null, {}, 1, "text", true]) add(`nonarray tasks root ${json(value)}`, seed(value), list, create(), reload);
add("invalid task entries filtered and defaults persisted", seed([task(), null, {}, task({ id: OTHER, name: "Other", runs: -1 })]), list, update(TASK, { prompt: "Changed" }), reload);
add("invalid running entry discarded without dropping valid sibling", seed([task({ running: { workspaceId: "w", sessionId: null, startedAt: 0, mode: "manual", missed: -1 } }), task({ id: OTHER, name: "Other" })]), list, create(), reload);
for (const text of ["{", '[{"name":"broken"}', '[{"prompt":"\\q"}]', '[{"a":1e}]']) add(`tasks syntax corruption ${json(text)}`, { action: "seed", path: "tasks.json", text }, list, create(), reload);
add("physical invalid UTF8 task prompt Node replacement", { action: "seedBytes", path: "tasks.json", dataBase64: Buffer.concat([Buffer.from(`[${json(task()).replace('"Prompt"', '"__INVALID__"')}]`.split("__INVALID__")[0]), Buffer.from([0xed, 0xa0, 0x80]), Buffer.from(`[${json(task()).replace('"Prompt"', '"__INVALID__"')}]`.split("__INVALID__")[1])]).toString("base64") }, list, update(TASK, { enabled: false }), reload);
add("physical invalid UTF8 outside string is syntax corruption", { action: "seedBytes", path: "tasks.json", dataBase64: Buffer.from([0x5b, 0xff, 0x5d]).toString("base64") }, list, create());
const deep = "[".repeat(30_000) + "0" + "]".repeat(30_000);
for (const [label, discarded] of [["overflow", "1e400"], ["deep30000", deep], ["surrogate", '"\\ud800"']]) {
  const rawTask = json(task());
  add(`task stripped unknown ${label}`, { action: "seed", path: "tasks.json", text: `[${rawTask.replace(/}$/, `,"unused":${discarded}}`)}]` }, list, update(TASK, { prompt: "Changed" }), reload);
  add(`task duplicate name last wins ${label}`, { action: "seed", path: "tasks.json", text: `[${rawTask.replace('"name":"Nombre"', `"name":${discarded},"name":"Nombre"`)}]` }, list, update(TASK, {}), reload);
  add(`run stripped unknown ${label}`, { action: "seed", path: `tasks/${TASK}.json`, text: `[${json(run()).replace(/}$/, `,"unused":${discarded}}`)}]` }, { action: "listRuns", taskIdText: json(TASK) }, { action: "identify", taskIdText: json(TASK), at: 1.25, sessionIdText: '"s"' });
}
for (const [label, discarded] of [["overflow", "1e400"], ["deep30000", deep]]) add(`run duplicate at last wins ${label}`, { action: "seed", path: `tasks/${TASK}.json`, text: `[${json(run()).replace('"at":1.25', `"at":${discarded},"at":1.25`)}]` }, { action: "listRuns", taskIdText: json(TASK) }, { action: "identify", taskIdText: json(TASK), at: 1.25, sessionIdText: '"chosen"' });
add("known deep wrong type invalidates only one task row", { action: "seed", path: "tasks.json", text: `[${json(task()).replace('"prompt":"Prompt"', `"prompt":${deep}`)},${json(task({ id: OTHER, name: "Other" }))}]` }, list, create());
add("running duplicate session last wins strips deep unknown", { action: "seed", path: "tasks.json", text: `[${json(task({ running: { workspaceId: "w", sessionId: null, startedAt: 1.25, mode: "manual", missed: 0 } })).replace('"sessionId":null', `"sessionId":${deep},"sessionId":"\\ud800","unknown":${deep}`)}]` }, list, update(TASK, {}));
add("nested schedule duplicate last wins strips overflow", { action: "seed", path: "tasks.json", text: `[${json(task()).replace('"everyMinutes":20', '"everyMinutes":1e400,"everyMinutes":20,"unknown":1e400')}]` }, list, update(TASK, {}));
add("nested strict model unknown invalidates only its task", seed([task({ model: { providerID: "p", modelID: "m", unknown: true } }), task({ id: OTHER, name: "Other" })]), list);
add("escaped duplicate task key last wins", { action: "seed", path: "tasks.json", text: `[${json(task()).replace('"prompt":"Prompt"', '"prompt":"first","pr\\u006fmpt":"\\udfff"')}]` }, list, update(TASK, {}));
add("malformed discarded property still syntax corruption", { action: "seed", path: "tasks.json", text: `[${json(task()).replace(/}$/, ',"unused":"\\q"}')}]` }, list, update(TASK, {}));
add("create duplicate trimmed name", create(), create({ name: " Nombre " }), reload);
add("update duplicate name", seed([task(), task({ id: OTHER, name: "Other" })]), update(OTHER, { name: "Nombre" }), reload);
add("twenty task limit precedes duplicate name", seed(Array.from({ length: 20 }, (_, i) => task({ id: `task_fixture_${i}`, name: `Name ${i}` }))), create({ name: "Name 0" }), reload);
add("nineteen tasks allow final twentieth", seed(Array.from({ length: 19 }, (_, i) => task({ id: `task_fixture_${i}`, name: `Name ${i}` }))), create(), create({ name: "Extra" }), reload);
for (const extra of [{ name: "" }, { name: "x".repeat(121) }, { prompt: "" }, { prompt: "x".repeat(8001) }, { catchUp: null }, { schedule: { kind: "weekly", daysOfWeek: [0, 0], hour: 1, minute: 2 } }]) add(`create invalid input ${json(extra).slice(0, 100)}`, create(extra), list);
add("update invalid name retains file", seed([task()]), update(TASK, { name: "" }), reload);
add("missing task update patch delete", update(TASK, {}), { action: "patch", taskIdText: json(TASK), patchText: json({ runs: 1 }) }, { action: "delete", taskIdText: json(TASK) }, list);
for (const schedule of [{ kind: "interval", everyMinutes: 1 }, { kind: "daily", hour: 0, minute: 0 }, { kind: "weekly", daysOfWeek: [6, 0], hour: 12, minute: 30 }, { kind: "monthly", dayOfMonth: 31, hour: 23, minute: 59 }, { kind: "once", at: NOW + 60_000 }]) add(`schedule ${schedule.kind} create pause resume update`, create({ schedule }), update("$0", { enabled: false }), update("$0", { enabled: true }), update("$0", { schedule }), reload);
add("once past create rejected even paused", create({ schedule: { kind: "once", at: NOW } }, false), list);
add("unchanged past once update allowed new past rejected", seed([task({ schedule: { kind: "once", at: NOW - 1000 } })]), update(TASK, { schedule: { kind: "once", at: NOW - 1000 } }), update(TASK, { schedule: { kind: "once", at: NOW - 2000 } }), reload);
add("update enabled extracted despite input schema strip", seed([task()]), update(TASK, { enabled: false, unknown: "ignored" }), reload);
add("patch task running claim and release", seed([task()]), { action: "patch", taskIdText: json(TASK), patchText: json({ running: { workspaceId: "\ud800", sessionId: null, startedAt: 1.25, mode: "scheduled", missed: 2 }, lastStatus: "running", runs: 1, nextRunAt: NOW + 60_000 }) }, { action: "patch", taskIdText: json(TASK), patchText: json({ running: null, lastStatus: "ok", lastRunAt: NOW }) }, reload);
for (const value of [null, {}, "text", false]) add(`nonarray run log ${json(value)}`, seedRuns(value), { action: "listRuns", taskIdText: json(TASK) }, append(run()), { action: "listRuns", taskIdText: json(TASK) });
for (const text of ["{", '[{"detail":"\\q"}]', '[{"at":1e}]']) add(`corrupt run log becomes empty ${json(text)}`, { action: "seed", path: `tasks/${TASK}.json`, text }, { action: "listRuns", taskIdText: json(TASK) }, append(run()), { action: "listRuns", taskIdText: json(TASK) });
add("run invalid entries filtered and defaults added on read", seedRuns([run(), null, {}, run({ at: 2, detail: "x".repeat(2001) }), run({ at: 3, missed: -1 })]), { action: "listRuns", taskIdText: json(TASK) }, append(run({ at: 4 })), { action: "listRuns", taskIdText: json(TASK) });
add("physical invalid UTF8 run detail replacement", { action: "seedBytes", path: `tasks/${TASK}.json`, dataBase64: Buffer.concat([Buffer.from(`[${json(run()).replace('"detail":null', '"detail":"')}`.replace(/}$/, "")), Buffer.from([0xff]), Buffer.from('"}]')]).toString("base64") }, { action: "listRuns", taskIdText: json(TASK) });
add("run cap keeps twenty newest entries", seedRuns(Array.from({ length: 20 }, (_, i) => run({ at: i + 0.25 }))), append(run({ at: 99.25 })), { action: "listRuns", taskIdText: json(TASK) });
add("fractional identify exact equality no truncation", seedRuns([run({ at: 1.25 }), run({ at: 1 })]), { action: "identify", taskIdText: json(TASK), at: 1.25, sessionIdText: '"fraction"' }, { action: "identify", taskIdText: json(TASK), at: 1, sessionIdText: '"integer"' }, { action: "listRuns", taskIdText: json(TASK) });
add("fractional isolate exact equality no truncation", seedRuns([run({ at: 1.25 }), run({ at: 1 })]), { action: "isolate", taskIdText: json(TASK), at: 1.25, isolationIdText: '"fraction"' }, { action: "isolate", taskIdText: json(TASK), at: 1, isolationIdText: '"integer"' }, { action: "listRuns", taskIdText: json(TASK) });
add("fractional identify integer lookup must not hit", seedRuns([run()]), { action: "identify", taskIdText: json(TASK), at: 1, sessionIdText: '"wrong"' }, { action: "listRuns", taskIdText: json(TASK) });
add("fractional isolate integer lookup must not hit", seedRuns([run()]), { action: "isolate", taskIdText: json(TASK), at: 1, isolationIdText: '"wrong"' }, { action: "listRuns", taskIdText: json(TASK) });
add("run mutation matches first dispatched only", seedRuns([run({ status: "ok" }), run({ sessionId: "first" }), run({ sessionId: "second" })]), { action: "identify", taskIdText: json(TASK), at: 1.25, sessionIdText: '"chosen"' }, { action: "finish", taskIdText: json(TASK), at: 1.25, patchText: json({ status: "blocked" }) }, { action: "listRuns", taskIdText: json(TASK) });
for (const [label, detail] of [["absent", undefined], ["empty", ""], ["split pair", "x".repeat(1999) + "😀"], ["pairs", "😀".repeat(1001)], ["high", "\ud800".repeat(2001)]]) add(`finish UTF16 boundary ${label}`, append(run()), { action: "finish", taskIdText: json(TASK), at: 1.25, patchText: json({ status: "ok", detail }) }, { action: "listRuns", taskIdText: json(TASK) });
for (const status of ["ok", "failed", "blocked", "skipped_overlap"]) add(`finish status ${status} no second mutation`, append(run()), { action: "finish", taskIdText: json(TASK), at: 1.25, patchText: json({ status, detail: "done" }) }, { action: "finish", taskIdText: json(TASK), at: 1.25, patchText: json({ status: "failed", detail: "ignored" }) }, { action: "listRuns", taskIdText: json(TASK) });
for (const taskId of ["../escape", "task_fixture", "TASK_11111111-1111-4111-8111-111111111111", "task_11111111-1111-4111-8111-11111111111G", "\ud800"]) add(`run path rejects ${json(taskId)}`, { action: "listRuns", taskIdText: json(taskId) }, append(run(), taskId), { action: "identify", taskIdText: json(taskId), at: 1.25, sessionIdText: '"s"' }, { action: "isolate", taskIdText: json(taskId), at: 1.25, isolationIdText: '"i"' }, { action: "finish", taskIdText: json(taskId), at: 1.25, patchText: json({ status: "ok" }) });
add("delete removes run log after task file", seed([task()]), seedRuns([run()]), { action: "delete", taskIdText: json(TASK) }, list, { action: "listRuns", taskIdText: json(TASK) });
add("nongenerated persisted id deletion writes before runpath error", seed([task({ id: "task_fixture" })]), { action: "delete", taskIdText: json("task_fixture") }, reload);

add("pretty JS number boundaries and negative zero", { action: "pretty", inputText: "[-0,1e-7,1e-6,1e20,1e21,9007199254740992,1.25]" });
add("pretty nested empty containers", { action: "pretty", inputText: '{"emptyObject":{},"emptyArray":[],"nested":[{},[],{"a":[]}]}' });
add("pretty index keys and insertion order", { action: "pretty", inputText: '{"b":1,"10":10,"2":2,"01":1,"4294967294":4,"4294967295":5,"a":0}' });
add("pretty UTF16 lone keys values controls pair", { action: "pretty", inputText: json({ "\ud800": "\udfff", pair: "😀", controls: "\u0000\b\t\n\f\r\u001f", text: "é\u2028\u2029" }) });

// No schema clone is used to determine production outcomes. These assertions only type
// valid append/finish fixtures; append receives the original object (defaults/unknown intact).
function assertRun(value: unknown): asserts value is SpecialistTaskRun { runSchema.parse(value); }
const recordSchema = z.record(z.string(), z.unknown());
const finishInputSchema = z.object({ status: runSchema.shape.status.extract(["ok", "failed", "blocked", "skipped_overlap"]), detail: z.string().optional() }).strict();
function recordedError(error: unknown): z.infer<typeof errorSchema> {
  if (error instanceof ApiError) return { kind: "api", status: error.status, code: error.code, message: error.message };
  if (error instanceof z.ZodError) return { kind: "zod", issuesJson: json(error.issues) };
  if (error instanceof Error && "code" in error && typeof error.code === "string") return { kind: "io", name: error.name, code: error.code };
  throw error;
}
function canonicalId(index: number): string { return `task_00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`; }
function normalizeTask(value: unknown, ids: Map<string, string>): unknown {
  const object = recordSchema.parse(value);
  return typeof object.id === "string" && ids.has(object.id) ? { ...object, id: ids.get(object.id) } : object;
}
function normalizeResult(action: Step["action"], value: unknown, ids: Map<string, string>): unknown {
  if (["create", "update", "delete", "patch"].includes(action)) return normalizeTask(value, ids);
  if ((action === "list" || action === "reload") && Array.isArray(value)) return value.map(item => normalizeTask(item, ids));
  return value;
}
function normalizeTaskBytes(bytes: Buffer, ids: Map<string, string>): Buffer {
  // Applied exclusively after a TS task rewrite: known schema strips nested unknown ids.
  // Replace the id property token in place; keep all whitespace/numbers/property ordering.
  let text = bytes.toString("utf8");
  for (const [actual, normalized] of ids) text = text.replaceAll(`"id": "${actual}"`, `"id": "${normalized}"`);
  return Buffer.from(text, "utf8");
}
async function fileBytes(path: string): Promise<Buffer | null> {
  try { return await readFile(path); }
  catch (error) { if (error instanceof Error && "code" in error && error.code === "ENOENT") return null; throw error; }
}
async function snapshots(folder: string, ids: Map<string, string>, rewrittenTasks: boolean): Promise<z.infer<typeof snapshotSchema>[]> {
  const paths: string[] = [];
  async function walk(base: string, relative = ""): Promise<void> {
    for (const name of await readdir(base)) {
      const child = join(base, name), path = relative ? `${relative}/${name}` : name;
      const stat = await lstat(child);
      if (stat.isDirectory()) await walk(child, path);
      else if (stat.isFile()) paths.push(path);
      else throw new Error("Unexpected nonregular fixture file");
    }
  }
  await walk(folder);
  assert.ok(!paths.includes("tasks.lock"), "production lock is released after every step");
  assert.ok(paths.every(path => path === "tasks.json" || /^tasks\/task_[0-9a-f-]{36}\.json$/.test(path)), "no temporary or escaped file hidden from snapshots");
  const files = [];
  for (const path of paths.sort()) {
    let bytes: Buffer = await readFile(join(folder, path));
    if (path === "tasks.json" && rewrittenTasks) bytes = normalizeTaskBytes(bytes, ids);
    let normalizedPath = path;
    for (const [actual, normalized] of ids) if (path === `tasks/${actual}.json`) normalizedPath = `tasks/${normalized}.json`;
    files.push({ path: normalizedPath, text: bytes.toString("utf8"), dataBase64: bytes.toString("base64") });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
async function execute(entry: Entry, root: string): Promise<{ steps: Outcome[] }> {
  const config = { configPath: join(root, "server.json") };
  const folder = join(root, "specialists", APP);
  await mkdir(folder, { recursive: true });
  const ids = new Map<string, string>();
  const generated: string[] = [];
  const outcomes: Outcome[] = [];
  let rewrittenTasks = false;
  function resolveId(value: string): string {
    if (!/^\$\d+$/.test(value)) return value;
    const found = generated[Number(value.slice(1))];
    assert.ok(found, `fixture refers to absent create ${value}`);
    return found;
  }
  for (const step of entry.steps) {
    Date.now = () => step.now ?? NOW;
    let result: unknown;
    let error: z.infer<typeof errorSchema> | null = null;
    const before = await fileBytes(join(folder, "tasks.json"));
    try {
      if (step.action === "pretty") result = JSON.stringify(JSON.parse(step.inputText), null, 2);
      else if (step.action === "seed" || step.action === "seedBytes") {
        const path = join(folder, step.path);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, step.action === "seed" ? Buffer.from(step.text, "utf8") : Buffer.from(step.dataBase64, "base64"));
        if (step.path === "tasks.json") rewrittenTasks = false;
      } else if (step.action === "list" || step.action === "reload") {
        // A fresh config/file read, not a process restart: production has no task cache.
        result = await listTasks({ ...config }, APP);
      } else if (step.action === "create") {
        const owner = recordSchema.parse(JSON.parse(step.ownerText ?? "{}"));
        const created = await createTask(config, APP, JSON.parse(step.inputText), { ...(step.enabled === undefined ? {} : { enabled: step.enabled }), owner });
        ids.set(created.id, canonicalId(generated.length));
        generated.push(created.id);
        result = created;
      } else if (step.action === "update") {
        result = await updateTask(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))), recordSchema.parse(JSON.parse(step.inputText)), recordSchema.parse(JSON.parse(step.ownerText ?? "{}")));
      } else if (step.action === "delete") result = await deleteTask(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))));
      else if (step.action === "patch") {
        const patch = recordSchema.parse(JSON.parse(step.patchText));
        result = await patchTask(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))), current => ({ ...current, ...patch }));
      } else if (step.action === "listRuns") result = await listRuns(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))));
      else if (step.action === "append") {
        const value: unknown = JSON.parse(step.runText);
        assertRun(value);
        result = await appendRun(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))), value);
      } else if (step.action === "identify") result = await identifyRun(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))), step.at, z.string().parse(JSON.parse(step.sessionIdText)));
      else if (step.action === "isolate") result = await isolateRun(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))), step.at, z.string().parse(JSON.parse(step.isolationIdText)));
      else if (step.action === "finish") result = await finishRun(config, APP, resolveId(z.string().parse(JSON.parse(step.taskIdText))), step.at, finishInputSchema.parse(JSON.parse(step.patchText)));
    } catch (caught) { error = recordedError(caught); }
    const after = await fileBytes(join(folder, "tasks.json"));
    if (step.action !== "seed" && step.action !== "seedBytes" && after !== null && (before === null || !after.equals(before))) rewrittenTasks = true;
    outcomes.push({ resultJson: error !== null || result === undefined ? null : json(normalizeResult(step.action, result, ids)), error, files: await snapshots(folder, ids, rewrittenTasks) });
  }
  return { steps: outcomes };
}
const sourcePaths = ["task-store-lossless-contract.test.ts", "../src/specialists/tasks.ts", "../src/specialists/app-lock.ts", "../src/specialists/store.ts", "../src/runtime-db.ts", "../src/errors.ts", "../node_modules/zod/package.json", "../node_modules/zod/v4/core/checks.js", "../node_modules/zod/v4/core/util.js", "../node_modules/zod/v4/core/schemas.js"];
async function sourceHashes(): Promise<Record<string, string>> {
  return Object.fromEntries(await Promise.all(sourcePaths.map(async path => [path, createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex")])));
}
test("task store lossless oracle invokes production TS files", async () => {
  assert.equal(new Set(cases.map(entry => entry.name)).size, cases.length, "unique case names");
  const supplied = process.env.OPENWORK_TASK_STORE_SCRATCH;
  assert.ok(supplied && isAbsolute(supplied) && resolve(supplied).startsWith("/tmp/opencode/rust-lossless-task-store-"), "root must supply its own registered private scratch");
  const scratch = join(supplied, "task-store-oracle");
  // Parent owns/records supplied. Refuse an existing child, including previous failed runs.
  await mkdir(scratch, { recursive: false });
  const oldNow = Date.now, oldTZ = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    const recorded = [];
    for (const [index, entry] of cases.entries()) {
      entry.steps.forEach(step => stepSchema.parse(step));
      recorded.push({ ...entry, expected: await execute(entry, join(scratch, String(index))) });
    }
    const actual = envelopeSchema.parse({ schemaVersion: 1, source: SOURCE, cases: recorded });
    const schema = z.toJSONSchema(envelopeSchema);
    const zodVersion = z.object({ version: z.literal("4.6.6") }).parse(JSON.parse(await readFile(new URL("../node_modules/zod/package.json", import.meta.url), "utf8"))).version;
    const digest = z.string().regex(/^[a-f0-9]{64}$/);
    const provenanceSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), generator: z.literal(GENERATOR), zodVersion: z.literal(zodVersion), sourcesSha256: z.record(z.string(), digest), vectorsSha256: digest }).strict();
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
    const steps = actual.cases.flatMap(entry => entry.expected.steps);
    console.log(`Lossless task store: ${actual.cases.length} real TS cases, ${steps.length} steps, ${steps.filter(step => step.error !== null).length} errors; no exclusions`);
  } finally {
    Date.now = oldNow;
    if (oldTZ === undefined) delete process.env.TZ; else process.env.TZ = oldTZ;
    await rm(scratch, { recursive: true, force: true });
  }
});

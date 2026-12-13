// The oracle calls production TS protocol functions. No server, timer or user files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { z } from "zod";
import { ApiError } from "../src/errors.js";
import {
  parseSchedulerCommand, parseSchedulerAck, canonicalSchedulerCommand, canonicalSchedulerJson,
  schedulerCommandHash, resolveSchedulerReplay, guardSchedulerAdmission, SCHEDULER_CONTROL_MAX_BODY,
} from "../src/specialists/scheduler-control-protocol.js";

const UPDATE = process.env.SCHEDULER_LOSSLESS_UPDATE_VECTORS === "1";
const VECTORS = new URL("../../../contracts/scheduler-lossless/v1/vectors.json", import.meta.url);
const SOURCE = "apps/server/src/specialists/scheduler-control-protocol.ts";
const GENERATOR = "apps/server/test/scheduler-lossless-contract.test.ts";
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const wireInputSchema = z.object({ text: z.string(), fillCount: z.number().int().nonnegative().optional(), trailingSpaces: z.number().int().nonnegative().optional() }).strict();
const replayInputSchema = z.object({ commandText: z.string(), savedCommandText: z.string().nullable(), ackText: z.string(), ackFillCount: z.number().int().nonnegative().optional() }).strict();
const admissionInputSchema = z.object({ commandText: z.string(), currentText: z.string() }).strict();
// Fixture typing only: production guardSchedulerAdmission remains the sole decision oracle.
const currentSchema = z.object({ epoch: z.number(), nextSeq: z.number(), configFingerprint: z.string() }).strict();
const entrySchema = z.discriminatedUnion("action", [
  z.object({ name: z.string(), action: z.literal("command"), input: wireInputSchema }).strict(),
  z.object({ name: z.string(), action: z.literal("ack"), input: wireInputSchema }).strict(),
  z.object({ name: z.string(), action: z.literal("replay"), input: replayInputSchema }).strict(),
  z.object({ name: z.string(), action: z.literal("admission"), input: admissionInputSchema }).strict(),
]);
const resultSchema = z.union([
  z.object({ accepted: z.literal(false), error: z.object({ status: z.number().int(), code: z.string(), message: z.string() }).strict() }).strict(),
  z.object({ accepted: z.literal(true), json: z.string(), canonical: z.string(), hash: hashSchema }).strict(),
  z.object({ accepted: z.literal(true), admitted: z.literal(true) }).strict(),
]);
const envelopeSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), cases: z.array(z.discriminatedUnion("action", [
  z.object({ name: z.string(), action: z.literal("command"), input: wireInputSchema, expected: resultSchema }).strict(),
  z.object({ name: z.string(), action: z.literal("ack"), input: wireInputSchema, expected: resultSchema }).strict(),
  z.object({ name: z.string(), action: z.literal("replay"), input: replayInputSchema, expected: resultSchema }).strict(),
  z.object({ name: z.string(), action: z.literal("admission"), input: admissionInputSchema, expected: resultSchema }).strict(),
])).min(1) }).strict();
type Entry = z.infer<typeof entrySchema>;
type Result = z.infer<typeof resultSchema>;
const cases: Entry[] = [];
const meta = { protocol: 1, reqId: "request", epoch: 1, seq: 1, configFingerprint: "config" };
const identity = { applicationId: "app_fixture", taskId: "task_fixture" };
const taskInput = { name: "Name", prompt: "Prompt", schedule: { kind: "interval", everyMinutes: 20 } };
const task = { id: "task_fixture", ...taskInput, enabled: false, createdAt: 1.25, updatedAt: -0.5, nextRunAt: null, lastRunAt: null, lastStatus: null, runs: 0, running: null };
const running = { workspaceId: "workspace", sessionId: null, startedAt: 1.25, mode: "manual", missed: 0 };
const flags = { specialistApplications: true, scheduledTasks: true, taskDryRun: true, projectsExperience: true, taskIsolationReview: true };
const operations = ["scheduler.configure", "scheduler.trigger", "scheduler.dryRun", "scheduler.stop", "tasks.create", "tasks.update", "tasks.delete"];
function command(op: string, payload: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> { return { ...meta, op, payload, ...extra }; }
function payload(op: string): unknown {
  if (op === "scheduler.configure") return { readOnly: false, flags };
  if (op === "scheduler.stop") return {};
  if (op === "tasks.create") return { applicationId: identity.applicationId, input: taskInput };
  if (op === "tasks.update") return { ...identity, input: {} };
  return identity;
}
function result(op: string): unknown {
  if (op === "scheduler.configure") return { ready: true };
  if (op === "scheduler.stop") return { drained: false };
  if (op === "scheduler.trigger") return { ok: true, detail: "queued" };
  if (op === "scheduler.dryRun") return { ok: false, detail: "blocked", sessionId: "session", workspaceId: "workspace" };
  return task;
}
function ack(op: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const run = op === "scheduler.trigger" || op === "scheduler.dryRun";
  return { ...meta, state: "completed", replayed: false, ...(run ? { runId: "00000000-0000-4000-8000-000000000001" } : {}), op, result: result(op), ...extra };
}
function text(value: unknown): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error("Unserializable fixture");
  return encoded;
}
function wire(name: string, action: "command" | "ack", value: unknown): void { raw(name, action, text(value)); }
function raw(name: string, action: "command" | "ack", value: string, trailingSpaces?: number): void {
  cases.push({ name, action, input: { text: value, ...(trailingSpaces === undefined ? {} : { trailingSpaces }) } });
}
function replay(name: string, cmd: unknown, saved: unknown | null, snapshot: unknown): void {
  cases.push({ name, action: "replay", input: { commandText: text(cmd), savedCommandText: saved === null ? null : text(saved), ackText: text(snapshot) } });
}
function admission(name: string, cmd: unknown, current: unknown): void {
  cases.push({ name, action: "admission", input: { commandText: text(cmd), currentText: text(current) } });
}
for (const op of operations) {
  wire(`command ${op} base`, "command", command(op, payload(op)));
  wire(`ack ${op} completed result`, "ack", ack(op));
  wire(`ack ${op} completed error`, "ack", ack(op, { result: undefined, error: { status: 409, code: "blocked", message: "Blocked" } }));
  for (const state of ["admitted", "pending", "uncertain"]) wire(`ack ${op} ${state} no outcome`, "ack", ack(op, { state, result: undefined }));
  wire(`ack ${op} completed no outcome`, "ack", ack(op, { result: undefined }));
  wire(`ack ${op} completed both outcomes`, "ack", ack(op, { error: { status: 409, code: "blocked", message: "Blocked" } }));
  wire(`ack ${op} pending result forbidden`, "ack", ack(op, { state: "pending" }));
}
const strings: [string, string][] = [["high", "\ud800"], ["low", "\udfff"], ["pair", "😀"], ["replacement", "�"], ["literal backslash", "\\ud800"]];
for (const [label, value] of strings) {
  for (const field of ["reqId", "configFingerprint"]) {
    wire(`command metadata ${field} ${label}`, "command", command("scheduler.stop", {}, { [field]: value }));
    wire(`ack metadata ${field} ${label}`, "ack", ack("scheduler.stop", { [field]: value }));
  }
  for (const field of ["applicationId", "taskId"]) wire(`command identity ${field} ${label}`, "command", command("tasks.delete", { ...identity, [field]: value }));
  for (const field of ["name", "prompt"]) wire(`command input ${field} ${label}`, "command", command("tasks.create", { applicationId: "app", input: { ...taskInput, [field]: value } }));
  for (const field of ["providerID", "modelID"]) wire(`command model ${field} ${label}`, "command", command("tasks.create", { applicationId: "app", input: { ...taskInput, model: { providerID: "p", modelID: "m", [field]: value } } }));
  wire(`command owner workspace ${label}`, "command", command("tasks.create", { applicationId: "app", input: taskInput, options: { owner: { workspaceId: value } } }));
  wire(`command update input prompt ${label}`, "command", command("tasks.update", { ...identity, input: { prompt: value } }));
  wire(`command update owner workspace ${label}`, "command", command("tasks.update", { ...identity, input: {}, owner: { workspaceId: value } }));
  for (const field of ["id", "name", "prompt", "workspaceId"]) wire(`ack task ${field} ${label}`, "ack", ack("tasks.create", { result: { ...task, [field]: value } }));
  for (const field of ["providerID", "modelID"]) wire(`ack task model ${field} ${label}`, "ack", ack("tasks.update", { result: { ...task, model: { providerID: "p", modelID: "m", [field]: value } } }));
  for (const field of ["workspaceId", "sessionId", "evidencePath", "isolationId"]) wire(`ack running ${field} ${label}`, "ack", ack("tasks.create", { result: { ...task, running: { ...running, [field]: value } } }));
  for (const field of ["code", "message"]) wire(`ack error ${field} ${label}`, "ack", ack("tasks.delete", { result: undefined, error: { status: 500, code: "error", message: "message", [field]: value } }));
  for (const field of ["detail", "sessionId", "workspaceId"]) wire(`ack dryrun ${field} ${label}`, "ack", ack("scheduler.dryRun", { result: { ok: false, [field]: value } }));
  const cmd = command("tasks.delete", { ...identity, taskId: value }, { reqId: value, configFingerprint: value });
  replay(`replay exact ${label}`, cmd, cmd, ack("tasks.delete", { reqId: value, configFingerprint: value }));
  replay(`replay request conflict ${label}`, cmd, cmd, ack("tasks.delete"));
  admission(`admission exact ${label}`, cmd, { epoch: 1, nextSeq: 1, configFingerprint: value });
  admission(`admission fingerprint differs ${label}`, cmd, { epoch: 1, nextSeq: 1, configFingerprint: `${value}x` });
}
const wireActions: ("command" | "ack")[] = ["command", "ack"];
for (const action of wireActions) {
  const base = action === "command" ? command("scheduler.stop", {}) : ack("scheduler.stop");
  for (const field of ["reqId", "configFingerprint"]) {
    for (const length of [255, 256, 257]) {
      wire(`${action} ${field} ASCII bytes ${length}`, action, { ...base, [field]: "x".repeat(length) });
      wire(`${action} ${field} surrogate bytes ${length}`, action, { ...base, [field]: "\ud800".repeat(85) + "x".repeat(length - 255) });
    }
    for (const [label, value] of [["empty", ""], ["spaces", " \t\ufeff\u3000 "], ["trim preserved", " x "], ["NEL", "\u0085"], ["zero width", "\u200b"]]) wire(`${action} ${field} ${label}`, action, { ...base, [field]: value });
  }
  for (const field of ["epoch", "seq"]) for (const value of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, null, "1"]) wire(`${action} ${field} ${text(value)}`, action, { ...base, [field]: value });
  for (const field of ["protocol", "op"]) for (const value of [null, 2, "unknown"]) wire(`${action} invalid ${field} ${text(value)}`, action, { ...base, [field]: value });
  for (const [label, value] of [["null", null], ["array", []], ["string", "x"], ["number", 1]]) wire(`${action} root ${label}`, action, value);
  raw(`${action} malformed trailing`, action, `${text(base)}x`);
  raw(`${action} empty body`, action, "");
  for (const delta of [-1, 0, 1]) {
    const encoded = text(base);
    raw(`${action} body bytes limit ${delta}`, action, encoded, SCHEDULER_CONTROL_MAX_BODY + delta - Buffer.byteLength(encoded));
  }
}
for (const op of operations) {
  const expectedRun = op === "scheduler.trigger" || op === "scheduler.dryRun";
  wire(`ack ${op} wrong run identity`, "ack", ack(op, { runId: expectedRun ? undefined : "00000000-0000-4000-8000-000000000001" }));
}
for (const value of [null, "", "not-a-uuid", "00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff", "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF", "12345678-abcd-1abc-8abc-123456789abc", "12345678-ABCD-8ABC-ABCD-123456789ABC", "12345678-abcd-0abc-8abc-123456789abc", "12345678-abcd-9abc-8abc-123456789abc", "12345678-abcd-4abc-7abc-123456789abc", "12345678-abcd-4abc-cabc-123456789abc", "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000001x"]) wire(`ack UUID ${text(value)}`, "ack", ack("scheduler.trigger", { runId: value }));
for (const state of [null, "", "running", 1]) wire(`ack state ${text(state)}`, "ack", ack("scheduler.stop", { state }));
for (const status of [399, 400, 599, 600, 400.5, "500"]) wire(`ack error status ${text(status)}`, "ack", ack("scheduler.stop", { result: undefined, error: { status, code: "error", message: "detail" } }));
for (const field of ["code", "message"]) for (const value of ["", null, 1]) wire(`ack error field ${field} ${text(value)}`, "ack", ack("scheduler.stop", { result: undefined, error: { status: 400, code: "error", message: "detail", [field]: value } }));
for (const field of ["createdAt", "updatedAt", "nextRunAt", "lastRunAt"]) {
  wire(`ack task fraction ${field}`, "ack", ack("tasks.create", { result: { ...task, [field]: 1.25 } }));
  raw(`ack task overflow ${field}`, "ack", text(ack("tasks.create", { result: { ...task, [field]: "__OVERFLOW__" } })).replace('"__OVERFLOW__"', "1e400"));
}
for (const field of ["model", "workspaceId", "running", "lastStatus"]) wire(`ack task explicit null ${field}`, "ack", ack("tasks.create", { result: { ...task, [field]: null } }));
for (const field of ["sessionId", "evidencePath", "isolationId", "skippedLogged"]) wire(`ack running null ${field}`, "ack", ack("tasks.create", { result: { ...task, running: { ...running, [field]: null } } }));

const deep = "[".repeat(30_000) + "0" + "]".repeat(30_000);
const malformedDeep = "[".repeat(30_000) + "0," + "]".repeat(30_000);
const baseCreate = text(command("tasks.create", { applicationId: "app", input: taskInput }));
for (const [label, unknown] of [["overflow", "1e400"], ["deep30000", deep], ["surrogate", '"\\ud800"'], ["malformed deep", malformedDeep], ["bad escape", '"\\q"']]) {
  raw(`command schedule discarded ${label}`, "command", baseCreate.replace('"everyMinutes":20', `"everyMinutes":20,"unused":${unknown}`));
  raw(`command root strict ${label}`, "command", baseCreate.replace(/}$/, `,"unused":${unknown}}`));
  const baseAck = text(ack("tasks.create", { result: { ...task, running } }));
  raw(`ack task discarded ${label}`, "ack", baseAck.replace('"id":"task_fixture"', `"id":"task_fixture","unused":${unknown}`));
  raw(`ack running discarded ${label}`, "ack", baseAck.replace('"startedAt":1.25', `"startedAt":1.25,"unused":${unknown}`));
  raw(`ack schedule discarded ${label}`, "ack", baseAck.replace('"everyMinutes":20', `"everyMinutes":20,"unused":${unknown}`));
  raw(`ack result strict ${label}`, "ack", text(ack("scheduler.trigger")).replace('"ok":true', `"ok":true,"unused":${unknown}`));
}
for (const [label, prior] of [["overflow", "1e400"], ["deep30000", deep], ["wrong type", "false"], ["surrogate", '"\\ud800"']]) {
  raw(`command duplicated reqId last valid ${label}`, "command", text(command("scheduler.stop", {})).replace('"reqId":"request"', `"reqId":${prior},"reqId":"request"`));
  raw(`command duplicated model last valid ${label}`, "command", text(command("tasks.create", { applicationId: "app", input: { ...taskInput, model: { providerID: "p", modelID: "m" } } })).replace('"providerID":"p"', `"providerID":${prior},"providerID":"p"`));
  raw(`ack duplicate task timestamp last valid ${label}`, "ack", text(ack("tasks.create")).replace('"createdAt":1.25', `"createdAt":${prior},"createdAt":1.25`));
  raw(`ack duplicate result strict last valid ${label}`, "ack", text(ack("scheduler.trigger")).replace('"ok":true', `"ok":${prior},"ok":true`));
}
raw("command escaped equivalent key last wins", "command", baseCreate.replace('"name":"Name"', '"name":"first","na\\u006de":"\\ud800"'));
raw("ack escaped equivalent key last wins", "ack", text(ack("tasks.create")).replace('"prompt":"Prompt"', '"prompt":"first","pr\\u006fmpt":"\\udfff"'));
raw("ack unknown surrogate key task stripped", "ack", text(ack("tasks.create")).replace('"id":"task_fixture"', '"id":"task_fixture","\\ud800":1'));
raw("command model surrogate key strict", "command", text(command("tasks.create", { applicationId: "app", input: { ...taskInput, model: { providerID: "p", modelID: "m" } } })).replace('"providerID":"p"', '"providerID":"p","\\ud800":1'));
raw("ack root surrogate key strict", "ack", text(ack("scheduler.stop")).replace(/}$/, ',"\\ud800":1}'));
raw("command invalid overwritten escape still syntax error", "command", baseCreate.replace('"prompt":"Prompt"', '"prompt":"\\q","prompt":"Prompt"'));
raw("ack invalid overwritten syntax still error", "ack", text(ack("tasks.create")).replace('"createdAt":1.25', '"createdAt":1e,"createdAt":1.25'));

const baseCommand = command("scheduler.stop", {});
replay("replay no stored snapshot", baseCommand, null, null);
replay("replay same command snapshot", baseCommand, baseCommand, ack("scheduler.stop"));
replay("replay changed command hash conflict", baseCommand, command("scheduler.stop", {}, { seq: 2 }), ack("scheduler.stop"));
replay("replay saved invalid command", baseCommand, { ...baseCommand, extra: true }, ack("scheduler.stop"));
replay("replay saved invalid ack", baseCommand, baseCommand, ack("scheduler.stop", { state: "uncertain" }));
for (const state of ["admitted", "pending", "uncertain"]) replay(`replay ${state} returns without admission`, baseCommand, baseCommand, ack("scheduler.stop", { state, result: undefined, epoch: 99, seq: 17, configFingerprint: "old" }));
for (const replayed of [false, true]) replay(`replay completed immutable ${replayed}`, baseCommand, baseCommand, ack("scheduler.stop", { replayed }));
for (const [label, value] of strings) replay(`replay normalized escapes ${label}`, command("tasks.create", { applicationId: "app", input: { ...taskInput, name: ` ${value} ` } }), command("tasks.create", { applicationId: "app", input: { ...taskInput, name: value } }), ack("tasks.create"));
const current = { epoch: 1, nextSeq: 1, configFingerprint: "config" };
admission("admission current", baseCommand, current);
admission("admission precedence epoch then sequence then config", baseCommand, { epoch: 2, nextSeq: 2, configFingerprint: "other" });
admission("admission precedence sequence then config", baseCommand, { ...current, nextSeq: 2, configFingerprint: "other" });
for (const value of [0, 2, Number.MAX_SAFE_INTEGER]) {
  admission(`admission epoch ${value}`, baseCommand, { ...current, epoch: value });
  admission(`admission nextSeq ${value}`, baseCommand, { ...current, nextSeq: value });
}
admission("admission whitespace fingerprint preserved", command("scheduler.stop", {}, { configFingerprint: " config " }), current);
admission("admission request id independent", command("scheduler.stop", {}, { reqId: "different" }), current);
admission("admission invalid command first", { ...baseCommand, seq: 0 }, current);

// Every discriminated schedule branch strips its own unknown properties before normalization.
for (const schedule of [
  { kind: "interval", everyMinutes: 20 }, { kind: "daily", hour: 3, minute: 4 },
  { kind: "weekly", daysOfWeek: [6, 0], hour: 2, minute: 1 },
  { kind: "monthly", dayOfMonth: 31, hour: 7, minute: 8 }, { kind: "once", at: 42 },
]) {
  const withExtra = { unknown: "\ud800", ...schedule };
  wire(`command schedule branch ${schedule.kind} unknown first`, "command", command("tasks.create", { applicationId: "app", input: { ...taskInput, schedule: withExtra } }));
  wire(`ack schedule branch ${schedule.kind} unknown first`, "ack", ack("tasks.create", { result: { ...task, schedule: withExtra } }));
}
for (const value of [null, false, "wrong"]) {
  wire(`command create options ${text(value)}`, "command", command("tasks.create", { applicationId: "app", input: taskInput, options: value }));
  wire(`command create owner ${text(value)}`, "command", command("tasks.create", { applicationId: "app", input: taskInput, options: { owner: value } }));
  wire(`command update owner ${text(value)}`, "command", command("tasks.update", { ...identity, input: {}, owner: value }));
}
for (const extra of [{ unused: 1 }, { "\ud800": 1 }, Object.fromEntries([["__proto__", 1]])]) {
  wire(`command strict owner ${text(extra)}`, "command", command("tasks.create", { applicationId: "app", input: taskInput, options: { owner: { workspaceId: "w", ...extra } } }));
  wire(`command strict options ${text(extra)}`, "command", command("tasks.create", { applicationId: "app", input: taskInput, options: extra }));
  wire(`command strict input ${text(extra)}`, "command", command("tasks.create", { applicationId: "app", input: { ...taskInput, ...extra } }));
  wire(`ack strict error ${text(extra)}`, "ack", ack("tasks.delete", { result: undefined, error: { status: 409, code: "blocked", message: "Blocked", ...extra } }));
}
wire("command update empty partial", "command", command("tasks.update", { ...identity, input: {} }));
wire("command update explicit null model", "command", command("tasks.update", { ...identity, input: { model: null } }));
wire("command update enabled false", "command", command("tasks.update", { ...identity, input: { enabled: false } }));
wire("command update enabled null invalid", "command", command("tasks.update", { ...identity, input: { enabled: null } }));
raw("command owner duplicate isolation deep then valid", "command", text(command("tasks.create", { applicationId: "app", input: taskInput, options: { owner: { isolation: false } } })).replace('"isolation":false', `"isolation":${deep},"isolation":false`));
raw("command controls duplicate flag deep then valid", "command", text(command("scheduler.configure", payload("scheduler.configure"))).replace('"scheduledTasks":true', `"scheduledTasks":${deep},"scheduledTasks":true`));
raw("ack duplicate running deep then valid", "ack", text(ack("tasks.create", { result: { ...task, running } })).replace('"workspaceId":"workspace"', `"workspaceId":${deep},"workspaceId":"workspace"`));

// Construction descriptor keeps large raw inputs compact. The marker must occur once.
const FILL_MARKER = "__SCHEDULER_LOSSLESS_FILL__";
function expandFill(value: string, count: number | undefined): string {
  if (count === undefined) return value;
  assert.equal(value.split(FILL_MARKER).length, 2, "Exactly one fill marker is required");
  return value.replace(FILL_MARKER, "x".repeat(count));
}
const expandingAck = text(ack("tasks.create", { result: { ...task, prompt: FILL_MARKER } }));
const ackFillCount = SCHEDULER_CONTROL_MAX_BODY - Buffer.byteLength(expandingAck) + FILL_MARKER.length;
cases.push({ name: "ack raw limit accepts normalization beyond limit", action: "ack", input: { text: expandingAck, fillCount: ackFillCount } });
const expandCommand = command("tasks.create", { applicationId: "app", input: taskInput });
cases.push({ name: "replay validated snapshot may exceed raw limit after normalization", action: "replay", input: { commandText: text(expandCommand), savedCommandText: text(expandCommand), ackText: expandingAck, ackFillCount } });

function success(value: unknown): Result {
  const canonical = canonicalSchedulerJson(value);
  return { accepted: true, json: text(value), canonical, hash: createHash("sha256").update(canonical).digest("hex") };
}
function execute(entry: Entry): Result {
  try {
    if (entry.action === "command") {
      const value = parseSchedulerCommand(expandFill(entry.input.text, entry.input.fillCount) + " ".repeat(entry.input.trailingSpaces ?? 0));
      return { accepted: true, json: text(value), canonical: canonicalSchedulerCommand(value), hash: schedulerCommandHash(value) };
    }
    if (entry.action === "ack") {
      const wireText = expandFill(entry.input.text, entry.input.fillCount) + " ".repeat(entry.input.trailingSpaces ?? 0);
      const value = parseSchedulerAck(wireText);
      if (entry.input.fillCount !== undefined) {
        assert.equal(Buffer.byteLength(wireText), SCHEDULER_CONTROL_MAX_BODY);
        assert.ok(Buffer.byteLength(text(value)) > SCHEDULER_CONTROL_MAX_BODY, "Normalization must expand the accepted raw ACK");
      }
      return success(value);
    }
    const cmd = parseSchedulerCommand(entry.input.commandText);
    if (entry.action === "replay") {
      const saved = entry.input.savedCommandText;
      const snapshot = saved === null ? null : { commandHash: schedulerCommandHash(parseSchedulerCommand(saved)), ack: parseSchedulerAck(expandFill(entry.input.ackText, entry.input.ackFillCount)) };
      return success(resolveSchedulerReplay(cmd, snapshot));
    }
    const currentValue: unknown = JSON.parse(entry.input.currentText);
    guardSchedulerAdmission(cmd, currentSchema.parse(currentValue));
    return { accepted: true, admitted: true };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { accepted: false, error: { status: error.status, code: error.code, message: error.message } };
  }
}
const sources = ["scheduler-lossless-contract.test.ts", "../src/specialists/scheduler-control-protocol.ts", "../src/specialists/tasks.ts", "../node_modules/zod/package.json", "../node_modules/zod/v4/core/checks.js", "../node_modules/zod/v4/core/util.js", "../node_modules/zod/v4/core/schemas.js"];
async function sourceHashes(): Promise<Record<string, string>> {
  return Object.fromEntries(await Promise.all(sources.map(async path => [path, createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex")])));
}
test("scheduler lossless production TS oracle", async () => {
  assert.equal(new Set(cases.map(entry => entry.name)).size, cases.length);
  const actual = { schemaVersion: 1, source: SOURCE, cases: cases.map(entry => ({ ...entrySchema.parse(entry), expected: execute(entry) })) };
  envelopeSchema.parse(actual);
  const schema = z.toJSONSchema(envelopeSchema);
  const zodVersion = z.object({ version: z.literal("4.6.6") }).parse(JSON.parse(await readFile(new URL("../node_modules/zod/package.json", import.meta.url), "utf8"))).version;
  const provenanceSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), generator: z.literal(GENERATOR), zodVersion: z.literal(zodVersion), sourcesSha256: z.record(z.string(), hashSchema), vectorsSha256: hashSchema }).strict();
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
  console.log(`Scheduler lossless: ${actual.cases.length} real TS cases, ${actual.cases.filter(entry => entry.expected.accepted).length} accepted; no exclusions`);
});
test("altered scheduler oracle hash is detected", () => {
  const actual = execute(cases[0]);
  assert.ok(actual.accepted && "hash" in actual);
  assert.throws(() => assert.deepEqual(actual, { ...actual, hash: "0".repeat(64) }), assert.AssertionError);
});

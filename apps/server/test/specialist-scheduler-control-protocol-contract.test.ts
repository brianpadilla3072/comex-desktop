// Record only by executing the real new TS protocol module. No server/timer/user files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { z } from "zod";
import { ApiError } from "../src/errors.js";
import { runSchema } from "../src/specialists/tasks.js";
import {
  canonicalSchedulerCommand, canonicalSchedulerJson, guardSchedulerAdmission, parseSchedulerAck,
  parseSchedulerCommand, resolveSchedulerReplay, schedulerAckSchema, schedulerCommandHash,
  schedulerCommandSchema, SCHEDULER_CONTROL_MAX_BODY,
} from "../src/specialists/scheduler-control-protocol.js";

const UPDATE = process.env.SPECIALIST_SCHEDULER_CONTROL_UPDATE_VECTORS === "1";
const VECTORS = new URL("../../../contracts/specialist-scheduler-control/v1/command.json", import.meta.url);
const RUN = "11111111-1111-4111-8111-111111111111";
const NOW = 1_767_268_800_000;
const envelope = { protocol: 1, reqId: "req-fixture", epoch: 2, seq: 1, configFingerprint: "config-fixture" };
const identity = { applicationId: "app_fixture", taskId: "task_fixture" };
const controls = { readOnly: false, flags: { specialistApplications: true, scheduledTasks: true, taskDryRun: true, projectsExperience: true, taskIsolationReview: false } };
const taskInput = { name: "Informe", prompt: "Usar evidencia local.", schedule: { kind: "interval", everyMinutes: 20 } };
const storedTask = { id: "task_fixture", ...taskInput, enabled: true, createdAt: NOW + 0.25, updatedAt: NOW + 0.5, nextRunAt: NOW + 60_000.5, lastRunAt: null, lastStatus: null, runs: 0, running: null };
type JsonObject = Record<string, unknown>;
const caseSchema = z.object({
  name: z.string().min(1), action: z.enum(["command", "ack", "replay", "admission", "canonical", "task-run", "string-budget"]),
  support: z.enum(["portable", "utf16-unrepresentable", "number-unrepresentable", "depth-unrepresentable"]), input: z.unknown(), expected: z.unknown(),
}).strict();
const vectorsSchema = z.object({ schemaVersion: z.literal(1), source: z.literal("apps/server/src/specialists/scheduler-control-protocol.ts"), cases: z.array(caseSchema).min(1) }).strict();
type Case = Omit<z.infer<typeof caseSchema>, "expected">;
const cases: Case[] = [];
function add(name: string, action: Case["action"], input: unknown, support: Case["support"] = "portable") { cases.push({ name, action, input, support }); }
function command(op = "scheduler.trigger", payload: unknown = identity, patch: JsonObject = {}): JsonObject { return { ...envelope, op, payload, ...patch }; }
function ack(op = "scheduler.trigger", state = "admitted", patch: JsonObject = {}): JsonObject {
  return { ...envelope, op, state, replayed: false, ...(op === "scheduler.trigger" || op === "scheduler.dryRun" ? { runId: RUN } : {}), ...patch };
}
function ownProto(value: unknown): unknown { return JSON.parse(JSON.stringify(value).replace(/}$/, ',"__proto__":{"marker":true}}')); }

add("trigger valid", "command", { value: command() });
add("dryRun valid", "command", { value: command("scheduler.dryRun") });
add("configure controls mutable", "command", { value: command("scheduler.configure", controls) });
add("configure disabled controls valid", "command", { value: command("scheduler.configure", { readOnly: true, flags: { specialistApplications: false, scheduledTasks: false, taskDryRun: false, projectsExperience: false, taskIsolationReview: true } }) });
add("stop valid", "command", { value: command("scheduler.stop", {}) });
add("create defaults", "command", { value: command("tasks.create", { applicationId: identity.applicationId, input: taskInput }) });
add("create paused owner and pinned model", "command", { value: command("tasks.create", { applicationId: "", input: { ...taskInput, name: "  Informe ñ  ", prompt: "  https://fixture.invalid Bearer is prose  ", model: { providerID: "  local ", modelID: " fixture " }, catchUp: false }, options: { enabled: false, owner: { workspaceId: null, permissionMode: "auto", isolation: false } } }) });
add("update partial enabled and owner", "command", { value: command("tasks.update", { ...identity, input: { enabled: false, catchUp: false }, owner: { workspaceId: "w-fixture", isolation: true } }) });
add("update empty partial", "command", { value: command("tasks.update", { ...identity, input: {} }) });
add("delete arbitrary business id preserves lookup", "command", { value: command("tasks.delete", { applicationId: "", taskId: "not-a-uuid/ñ".repeat(40) }) });
for (const [name, schedule] of Object.entries({ daily: { kind: "daily", hour: 9, minute: 30 }, weekly: { kind: "weekly", daysOfWeek: [6, 0], hour: 1, minute: 2 }, monthly: { kind: "monthly", dayOfMonth: 31, hour: 4, minute: 5 }, once: { kind: "once", at: Number.MAX_SAFE_INTEGER } })) {
  add(`create ${name} schedule`, "command", { value: command("tasks.create", { applicationId: "a", input: { ...taskInput, schedule } }) });
}
add("emoji business limits use UTF16 units", "command", { value: command("tasks.create", { applicationId: "a", input: { ...taskInput, name: "😀".repeat(60), prompt: "😀".repeat(4000) } }) });
add("emoji business name exceeds units", "command", { value: command("tasks.create", { applicationId: "a", input: { ...taskInput, name: "😀".repeat(61) } }) });
add("emoji business prompt exceeds units", "command", { value: command("tasks.create", { applicationId: "a", input: { ...taskInput, prompt: "😀".repeat(4001) } }) });
add("metadata256ASCII", "command", { value: command(undefined, undefined, { reqId: "r".repeat(256), configFingerprint: "f".repeat(256) }) });
add("metadata257ASCII rejected", "command", { value: command(undefined, undefined, { reqId: "r".repeat(257) }) });
add("metadata64emoji256UTF8", "command", { value: command(undefined, undefined, { reqId: "😀".repeat(64) }) });
add("metadata65emoji260UTF8 rejected", "command", { value: command(undefined, undefined, { reqId: "😀".repeat(65) }) });
add("metadata BOM unicode trim preserved", "command", { value: command(undefined, undefined, { reqId: "\uFEFF\u00A0r\u3000", configFingerprint: "\uFEFFf\u00A0" }) });
add("metadata only BOM unicode whitespace rejected", "command", { value: command(undefined, undefined, { reqId: "\uFEFF\u00A0\u3000" }) });
add("metadata empty fingerprint rejected", "command", { value: command(undefined, undefined, { configFingerprint: "" }) });
add("safeInteger boundaries", "command", { value: command(undefined, undefined, { epoch: Number.MAX_SAFE_INTEGER, seq: Number.MAX_SAFE_INTEGER }) });
for (const [name, patch] of Object.entries({ protocol: { protocol: 2 }, negativeEpoch: { epoch: -1 }, zeroSeq: { seq: 0 }, fractionalSeq: { seq: 1.5 }, unsafeEpoch: { epoch: Number.MAX_SAFE_INTEGER + 1 }, unsafeSeq: { seq: Number.MAX_SAFE_INTEGER + 1 }, op: { op: "engine.shutdown" }, extra: { token: "synthetic-forbidden-field" } })) {
  add(`invalid envelope ${name}`, "command", { value: command(undefined, undefined, patch) });
}
add("lexical integers exponent and negative zero", "command", { text: '{"protocol":1.0,"reqId":"r","epoch":-0,"seq":1e0,"configFingerprint":"f","op":"tasks.create","payload":{"applicationId":"a","input":{"name":" x ","prompt":" p ","schedule":{"kind":"once","at":1e3}}}}' });
add("root own proto strict", "command", { value: ownProto(command()) });
add("payload own proto strict", "command", { value: command(undefined, ownProto(identity)) });
add("input own proto strict", "command", { value: command("tasks.create", { applicationId: "a", input: ownProto(taskInput) }) });
add("schedule own proto stripped existing schema", "command", { value: command("tasks.create", { applicationId: "a", input: { ...taskInput, schedule: ownProto(taskInput.schedule) } }) });
add("owner own proto strict", "command", { value: command("tasks.update", { ...identity, input: {}, owner: ownProto({ permissionMode: "auto" }) }) });
add("schedule unknown key stripped existing schema", "command", { value: command("tasks.create", { applicationId: "a", input: { ...taskInput, schedule: { ...taskInput.schedule, unused: "discarded" } } }) });
add("model unknown field rejected existing schema", "command", { value: command("tasks.update", { ...identity, input: { model: { providerID: "p", modelID: "m", token: "forbidden" } } }) });
add("owner bad permission rejected", "command", { value: command("tasks.update", { ...identity, input: {}, owner: { permissionMode: "ask" } }) });
add("payload URL field rejected", "command", { value: command(undefined, { ...identity, url: "http://fixture.invalid" }) });
add("malformed JSON", "command", { text: "{broken" });
add("top level scalar", "command", { text: "true" });
add("body over1MiB rejected", "command", { oversizedBytes: SCHEDULER_CONTROL_MAX_BODY + 1 });
add("body exactly1MiB whitespace is valid", "command", { paddedBytes: SCHEDULER_CONTROL_MAX_BODY, value: command() });
add("isolated UTF16 surrogate accepted TS unsupported Rust", "command", { text: JSON.stringify(command("tasks.create", { applicationId: "a", input: { ...taskInput, prompt: "\uD800" } })) }, "utf16-unrepresentable");
add("overflow Number in unknown schedule field stripped TS unsupported Rust", "command", { text: '{"protocol":1,"reqId":"r","epoch":0,"seq":1,"configFingerprint":"f","op":"tasks.create","payload":{"applicationId":"a","input":{"name":"n","prompt":"p","schedule":{"kind":"once","at":1000,"unused":1e400}}}}' });
add("underflow lexical Number becomes integer zero", "command", { text: '{"protocol":1,"reqId":"r","epoch":0,"seq":1,"configFingerprint":"f","op":"tasks.create","payload":{"applicationId":"a","input":{"name":"n","prompt":"p","schedule":{"kind":"once","at":1e-400}}}}' });
add("duplicate keys last value before normalization", "command", { text: '{"protocol":1,"reqId":"first","reqId":"last","epoch":0,"seq":1,"configFingerprint":"f","op":"scheduler.trigger","payload":{"applicationId":"a","taskId":"first","taskId":"last"}}' });
let deepUnknown: unknown = "leaf";
for (let depth = 0; depth < 200; depth++) deepUnknown = { unused: deepUnknown };
add("deep unknown schedule field stripped TS unsupported Rust", "command", { text: JSON.stringify(command("tasks.create", { applicationId: "a", input: { ...taskInput, schedule: { ...taskInput.schedule, unused: deepUnknown } } })) });

const results: Record<string, unknown> = { "scheduler.configure": { ready: true }, "scheduler.stop": { drained: true }, "scheduler.trigger": { ok: true }, "scheduler.dryRun": { ok: true, sessionId: "ses-fixture", workspaceId: "w-fixture" }, "tasks.create": storedTask, "tasks.update": storedTask, "tasks.delete": storedTask };
for (const [op, result] of Object.entries(results)) {
  add(`${op} completed typed result`, "ack", { value: ack(op, "completed", { result }) });
  add(`${op} completed original error`, "ack", { value: ack(op, "completed", { error: { status: 403, code: "read_only", message: "Server is read-only" } }) });
  for (const state of ["admitted", "pending", "uncertain"]) add(`${op} ${state} no outcome`, "ack", { value: ack(op, state) });
}
for (const [name, value] of Object.entries({
  missingRun: { ...ack(), runId: undefined }, otherRun: ack("scheduler.stop", "admitted", { runId: RUN }), badRun: ack(undefined, undefined, { runId: "task_fixture" }),
  nullRun: ack(undefined, undefined, { runId: null }), missingOutcome: ack(undefined, "completed"), pendingOutcome: ack(undefined, "pending", { result: { ok: true } }),
  bothOutcome: ack(undefined, "completed", { result: { ok: true }, error: { status: 500, code: "failure", message: "failed" } }),
  nullOutcome: ack(undefined, "completed", { result: null }), wrongTypedResult: ack("scheduler.configure", "completed", { result: { drained: true } }),
  resultExtra: ack(undefined, "completed", { result: { ok: true, token: "forbidden" } }),
  codeEmpty: ack(undefined, "completed", { error: { status: 500, code: "", message: "failure" } }),
  errorStatus: ack(undefined, "completed", { error: { status: 399, code: "failure", message: "failure" } }),
  errorExtra: ack(undefined, "completed", { error: { status: 500, code: "failure", message: "failure", token: "forbidden" } }),
  ackExtra: { ...ack(), unknown: true },
})) add(`invalid ack ${name}`, "ack", { value });
add("ack error message no invented limit", "ack", { value: ack(undefined, "completed", { error: { status: 422, code: "invalid_task", message: "Bearer and https://example.invalid are prose. ".repeat(100) } }) });
add("task ACK own proto stripped existing schema", "ack", { value: ack("tasks.create", "completed", { result: ownProto(storedTask) }) });
add("task ACK fractional running fields", "ack", { value: ack("tasks.update", "completed", { result: { ...storedTask, running: { workspaceId: "w", sessionId: null, startedAt: -1e30, mode: "manual", missed: 0 } } }) });
add("ACK root own proto strict", "ack", { value: ownProto(ack()) });
add("ACK body over1MiB rejected", "ack", { oversizedBytes: SCHEDULER_CONTROL_MAX_BODY + 1 });
add("ACK body exactly1MiB whitespace valid", "ack", { paddedBytes: SCHEDULER_CONTROL_MAX_BODY, value: ack() });
add("ACK raw1MiB expanded numbers defaults and replay remain valid", "ack", { largeAckBoundary: true, value: ack("tasks.update", "completed", { result: { ...storedTask, prompt: "", createdAt: 1_000_000, updatedAt: 1_000_000 } }), replayCommand: command("tasks.update", { ...identity, input: {} }) });

for (const state of ["admitted", "pending", "completed", "uncertain"]) {
  add(`replay ${state} returns original snapshot`, "replay", { command: command(), savedCommand: command(), ack: ack(undefined, state, state === "completed" ? { result: { ok: true, detail: "original" } } : {}) });
}
add("replay absent", "replay", { command: command(), savedCommand: null, ack: null });
add("replay changed payload conflict", "replay", { command: command(undefined, { ...identity, taskId: "different" }), savedCommand: command(), ack: ack(undefined, "completed", { result: { ok: true } }) });
add("replay changed epoch conflict", "replay", { command: command(undefined, undefined, { epoch: 3 }), savedCommand: command(), ack: ack() });
add("historical replay independent current admission", "replay", { command: command(), savedCommand: command(), ack: ack(undefined, "completed", { error: { status: 409, code: "task_running", message: "La tarea ya tiene una corrida en curso." } }), current: { epoch: 99, nextSeq: 999, configFingerprint: "changed" } });
const current = { epoch: envelope.epoch, nextSeq: envelope.seq, configFingerprint: envelope.configFingerprint };
for (const [name, context] of Object.entries({ valid: current, stale: { ...current, epoch: 3 }, sequence: { ...current, nextSeq: 2 }, configuration: { ...current, configFingerprint: "other" } })) add(`admission ${name}`, "admission", { command: command(), current: context });
add("canonical generic UTF16 key order and own proto", "canonical", { value: JSON.parse('{"\ue000":2,"😀":1,"10":10,"2":2,"nested":{"__proto__":{"x":1},"a":-0}}') });
add("canonical generic controls Unicode slash", "canonical", { value: { "a\n": "\b\t\n\f\r\u0001/\u2028\u2029ñ😀", integers: [0, -0, 1, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER] } });

// Shared schema/string regressions only: these are recorder actions, never wire ops.
for (const [field, max] of [["name", 120], ["prompt", 8000], ["providerID", 120], ["modelID", 200]] as const) {
  for (const length of [max, max + 1]) {
    const input = field === "providerID" || field === "modelID"
      ? { ...taskInput, model: { providerID: "p", modelID: "m", [field]: "😀".repeat(length) } }
      : { ...taskInput, [field]: "😀".repeat(length) };
    add(`Zod codepoints ${field} ${length}`, "command", { value: command("tasks.create", { applicationId: "a", input }) });
  }
}
for (const length of [200, 201]) add(`Zod codepoints owner workspaceId ${length}`, "command", { value: command("tasks.update", { ...identity, input: {}, owner: { workspaceId: "😀".repeat(length) } }) });
for (const length of [2000, 2001]) add(`Zod codepoints run detail ${length}`, "task-run", { value: { at: NOW, mode: "manual", missed: 0, workspaceId: "w", sessionId: null, status: "ok", detail: "😀".repeat(length) } });
add("JS budget and slice retain UTF16 emoji", "string-budget", { text: "😀x", max: 2 });
add("JS budget and slice retain UTF16 mixed", "string-budget", { text: "a😀z", max: 3 });

// Projection regression corpus: preserve raw JSON so JSON.parse, not object construction,
// decides duplicate precedence, escaped keys and syntax in values Zod later discards.
type RawMember = readonly [string, string];
function rawObject(members: readonly RawMember[]): string {
  return `{${members.map(([key, value]) => `${JSON.stringify(key)}:${value}`).join(",")}}`;
}
const rawEnvelope: RawMember[] = Object.entries(envelope).map(([key, value]) => [key, JSON.stringify(value)]);
const rawTaskFields: RawMember[] = [["name", '"n"'], ["prompt", '"p"']];
const rawIdentity = JSON.stringify(identity);
const rawOnce = '{"kind":"once","at":1000}';
const rawInput = (schedule: string) => rawObject([...rawTaskFields, ["schedule", schedule]]);
const rawPayload = (input: string) => rawObject([["applicationId", '"a"'], ["input", input]]);
function rawCommand(payload: string, op = '"tasks.create"', payloadFirst = false): string {
  return rawObject([...rawEnvelope, ...(payloadFirst ? [["payload", payload], ["op", op]] satisfies RawMember[] : [["op", op], ["payload", payload]] satisfies RawMember[])]);
}
function rawCase(name: string, text: string): void { add(`projection ${name}`, "command", { text }); }
const deep200 = `${"[".repeat(200)}0${"]".repeat(200)}`;
const deep3000 = `${"[".repeat(3000)}0${"]".repeat(3000)}`;
const discardedValues: RawMember[] = [
  ["overflow", "1e400"], ["negative overflow", "-1e400"], ["depth200", deep200], ["depth3000", deep3000],
  ["high surrogate", '"\\ud800"'], ["low surrogate", '"\\udfff"'],
  ["surrogate nested", '{"\\ud800":"\\udfff"}'],
];
for (const [label, value] of discardedValues) {
  for (const kindFirst of [false, true]) {
    const selected: RawMember[] = [["kind", '"once"'], ["at", "1000"]];
    const schedule = rawObject(kindFirst ? [...selected, ["unused", value]] : [["unused", value], ...selected]);
    for (const payloadFirst of [false, true]) {
      rawCase(`strip ${label}, kind ${kindFirst ? "before" : "after"}, payload ${payloadFirst ? "before" : "after"} op`, rawCommand(rawPayload(rawInput(schedule)), '"tasks.create"', payloadFirst));
    }
  }
}
for (const key of ["\uD800", "\uDFFF", "x\uD800y", "__proto__", "constructor", "toString"]) {
  rawCase(`strip unknown key ${JSON.stringify(key)}`, rawCommand(rawPayload(rawInput(rawObject([[key, "1e400"], ["kind", '"once"'], ["at", "1000"]])))));
}
for (const [label, schedule] of [
  ["once discards interval weekly daily monthly fields", '{"everyMinutes":1e400,"daysOfWeek":["\\ud800"],"hour":-1e400,"minute":null,"dayOfMonth":{},"kind":"once","at":1000}'],
  ["interval discards once field", `{"at":${deep3000},"kind":"interval","everyMinutes":20}`],
  ["daily discards weekly field", '{"daysOfWeek":1e400,"kind":"daily","hour":9,"minute":30}'],
  ["weekly discards monthly field", '{"dayOfMonth":"\\ud800","kind":"weekly","daysOfWeek":[0,6],"hour":9,"minute":30}'],
  ["monthly discards interval field", '{"everyMinutes":1e400,"kind":"monthly","dayOfMonth":31,"hour":9,"minute":30}'],
]) rawCase(label, rawCommand(rawPayload(rawInput(schedule))));

// Each duplicate is parsed before the real schema sees either value. Both orders matter.
for (const [field, valid, invalid] of [
  ["protocol", "1", "2"], ["reqId", '"r"', "null"], ["epoch", "2", "-1"], ["seq", "1", "0"],
  ["configFingerprint", '"f"', '""'],
]) {
  for (const invalidFirst of [true, false]) {
    const members = rawEnvelope.filter(([key]) => key !== field);
    const values = invalidFirst ? [invalid, valid] : [valid, invalid];
    rawCase(`duplicate metadata ${field} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`, rawObject([...members, [field, values[0]], [field, values[1]], ["op", '"scheduler.trigger"'], ["payload", rawIdentity]]));
  }
}
for (const [field, valid, invalid] of [
  ["op", '"scheduler.trigger"', '"not-an-op"'], ["payload", rawIdentity, "null"],
]) {
  for (const invalidFirst of [true, false]) {
    const values = invalidFirst ? [invalid, valid] : [valid, invalid];
    const rest: RawMember[] = field === "op" ? [["payload", rawIdentity]] : [["op", '"scheduler.trigger"']];
    rawCase(`duplicate ${field} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`, rawObject([...rawEnvelope, ...rest, [field, values[0]], [field, values[1]]]));
  }
}
for (const [label, invalid] of [["null", "null"], ["overflow", "1e400"], ["depth3000", deep3000]]) {
  for (const invalidFirst of [true, false]) {
    const values = invalidFirst ? [invalid, rawInput(rawOnce)] : [rawInput(rawOnce), invalid];
    rawCase(`duplicate input ${label} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`, rawCommand(rawObject([["applicationId", '"a"'], ["input", values[0]], ["input", values[1]]])));
    const schedules = invalidFirst ? [invalid, rawOnce] : [rawOnce, invalid];
    rawCase(`duplicate schedule ${label} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`, rawCommand(rawPayload(rawObject([...rawTaskFields, ["schedule", schedules[0]], ["schedule", schedules[1]]]))));
  }
}
for (const [label, valid, invalid] of [["string", '"once"', '"invalid"'], ["overflow", '"once"', "1e400"], ["depth3000", '"once"', deep3000]]) {
  for (const invalidFirst of [true, false]) {
    const values = invalidFirst ? [invalid, valid] : [valid, invalid];
    rawCase(`duplicate kind ${label} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`, rawCommand(rawPayload(rawInput(rawObject([["kind", values[0]], ["at", "1000"], ["kind", values[1]]])))));
  }
}
for (const [kind, field, valid, invalid, extra] of [
  ["once", "at", "1000", "1e400", []],
  ["interval", "everyMinutes", "20", deep3000, []],
  ["daily", "hour", "9", "24", [["minute", "30"]]],
  ["daily", "minute", "30", "60", [["hour", "9"]]],
  ["weekly", "daysOfWeek", "[0,6]", "[0,0]", [["hour", "9"], ["minute", "30"]]],
  ["monthly", "dayOfMonth", "31", "32", [["hour", "9"], ["minute", "30"]]],
] satisfies [string, string, string, string, RawMember[]][]) {
  for (const invalidFirst of [true, false]) {
    const values = invalidFirst ? [invalid, valid] : [valid, invalid];
    rawCase(`duplicate schedule ${field} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`, rawCommand(rawPayload(rawInput(rawObject([["kind", JSON.stringify(kind)], ...extra, [field, values[0]], [field, values[1]]])))));
  }
}
for (const [label, invalid] of [["overflow", "1e400"], ["depth3000", deep3000]]) {
  rawCase(`duplicate metadata reqId ${label} overwritten`, rawObject([...rawEnvelope, ["reqId", invalid], ["reqId", '"last"'], ["op", '"scheduler.trigger"'], ["payload", rawIdentity]]));
  rawCase(`duplicate op ${label} overwritten`, rawObject([...rawEnvelope, ["op", invalid], ["payload", rawIdentity], ["op", '"scheduler.trigger"']]));
  rawCase(`duplicate payload ${label} overwritten`, rawObject([...rawEnvelope, ["op", '"scheduler.trigger"'], ["payload", invalid], ["payload", rawIdentity]]));
}
rawCase("duplicate kind changes branch before strip", rawCommand(rawPayload(rawInput('{"kind":"interval","everyMinutes":1e400,"kind":"once","at":1000}'))));
rawCase("duplicate kind changes branch reversed", rawCommand(rawPayload(rawInput(`{"kind":"once","at":${deep3000},"kind":"interval","everyMinutes":20}`))));
for (const [label, text] of [
  ["escaped metadata equivalent last wins", rawObject([...rawEnvelope, ["op", '"scheduler.trigger"'], ["payload", rawIdentity]]).replace('"reqId":"req-fixture"', '"reqId":null,"req\\u0049d":"last"')],
  ["escaped discriminator equivalent last wins", rawCommand(rawPayload(rawInput('{"kind":null,"k\\u0069nd":"once","at":1000}')))],
  ["escaped schedule field equivalent last wins", rawCommand(rawPayload(rawInput('{"kind":"once","at":1e400,"\\u0061t":1000}')))],
  ["escaped payload key", rawCommand(rawPayload(rawInput(rawOnce))).replace('"payload":', '"pay\\u006coad":')],
  ["escaped input key", rawCommand(rawPayload(rawInput(rawOnce))).replace('"input":', '"in\\u0070ut":')],
  ["escaped op key", rawCommand(rawPayload(rawInput(rawOnce))).replace('"op":', '"\\u006fp":')],
  ["escaped schedule key", rawCommand(rawPayload(rawInput(rawOnce))).replace('"schedule":', '"schedu\\u006ce":')],
  ["escaped proto unknown schedule stripped", rawCommand(rawPayload(rawInput('{"kind":"once","at":1000,"__pro\\u0074o__":{"marker":true}}')))],
]) rawCase(label, text);
for (const [label, value] of [
  ["bad escape", '"\\q"'], ["bad unicode escape", '"\\uGGGG"'], ["short unicode escape", '"\\ud80"'],
  ["exponent missing digits", "1e+"], ["leading zero", "01"], ["array trailing comma", "[1,]"],
  ["object missing value", '{"x":}'], ["literal incomplete", "tru"], ["literal control character", '"line\nfeed"'],
  ["depth3000 invalid leaf", `${"[".repeat(3000)}1e+${"]".repeat(3000)}`],
]) rawCase(`malformed discarded ${label}`, rawCommand(rawPayload(rawInput(`{"kind":"once","at":1000,"unused":${value}}`))));
rawCase("malformed overwritten input still syntax checked", rawCommand(`{"applicationId":"a","input":[1,],"input":${rawInput(rawOnce)}}`));
rawCase("trailing garbage after valid command", `${rawCommand(rawPayload(rawInput(rawOnce)))} trailing`);
rawCase("trailing second JSON value", `${rawCommand(rawPayload(rawInput(rawOnce)))} {}`);
rawCase("unknown envelope overflow remains strict", rawObject([...rawEnvelope, ["op", '"scheduler.trigger"'], ["payload", rawIdentity], ["unused", "1e400"]]));
rawCase("unknown payload depth remains strict", rawCommand(rawObject([["applicationId", '"a"'], ["input", rawInput(rawOnce)], ["unused", deep3000]])));
rawCase("unknown input surrogate key remains strict", rawCommand(rawPayload(rawObject([...rawTaskFields, ["schedule", rawOnce], ["\uD800", '"discarded"']]))));

// Peer-review regressions: JSON.parse also resolves duplicates inside strict objects.
for (const [label, invalid] of [["overflow", "1e400"], ["depth3000", deep3000]]) {
  for (const invalidFirst of [true, false]) {
    const duplicate = (key: string, valid: string): RawMember[] => [[key, invalidFirst ? invalid : valid], [key, invalidFirst ? valid : invalid]];
    const suffix = `${label} ${invalidFirst ? "invalid then valid" : "valid then invalid"}`;
    rawCase(`nested model ${suffix}`, rawCommand(rawPayload(rawObject([...rawTaskFields, ["schedule", rawOnce], ["model", rawObject([...duplicate("providerID", '\"p\"'), ["modelID", '\"m\"']])]]))));
    rawCase(`nested options enabled ${suffix}`, rawCommand(rawObject([["applicationId", '\"a\"'], ["input", rawInput(rawOnce)], ["options", rawObject(duplicate("enabled", "true"))]])));
    rawCase(`nested options owner ${suffix}`, rawCommand(rawObject([["applicationId", '\"a\"'], ["input", rawInput(rawOnce)], ["options", rawObject([["owner", rawObject(duplicate("workspaceId", '\"w\"'))]])]])));
    rawCase(`nested update owner ${suffix}`, rawCommand(rawObject([["applicationId", '\"a\"'], ["taskId", '\"t\"'], ["input", "{}"], ["owner", rawObject(duplicate("workspaceId", '\"w\"'))]]), '\"tasks.update\"'));
    rawCase(`nested configure flags ${suffix}`, rawCommand(rawObject([["readOnly", "false"], ["flags", rawObject([["specialistApplications", "true"], ...duplicate("scheduledTasks", "true"), ["taskDryRun", "true"], ["projectsExperience", "true"], ["taskIsolationReview", "false"]])]]), '\"scheduler.configure\"'));
    rawCase(`nested trigger identity ${suffix}`, rawCommand(rawObject([["applicationId", '\"a\"'], ...duplicate("taskId", '\"t\"')]), '\"scheduler.trigger\"'));
  }
}

function object(value: unknown): JsonObject { return z.record(z.string(), z.unknown()).parse(value); }
function wire(input: JsonObject): string {
  if (typeof input.text === "string") return input.text;
  if (typeof input.oversizedBytes === "number") return " ".repeat(input.oversizedBytes);
  const text = JSON.stringify(input.value);
  if (input.largeAckBoundary === true) {
    const compact = text.replace('"createdAt":1000000', '"createdAt":1e6').replace('"updatedAt":1000000', '"updatedAt":1e6');
    return compact.replace('"prompt":""', `"prompt":"${"x".repeat(SCHEDULER_CONTROL_MAX_BODY - Buffer.byteLength(compact))}"`);
  }
  if (typeof input.paddedBytes === "number") return text + " ".repeat(input.paddedBytes - Buffer.byteLength(text));
  return text;
}
function run(entry: Case): unknown {
  try {
    const input = object(entry.input);
    switch (entry.action) {
      case "task-run": {
        const parsed = runSchema.safeParse(input.value);
        return parsed.success ? { success: true, data: parsed.data } : { success: false };
      }
      case "string-budget": {
        const text = z.string().parse(input.text);
        const max = z.number().int().nonnegative().parse(input.max);
        return { length: text.length, slice: text.slice(0, max) };
      }
      case "command": {
        const parsed = parseSchedulerCommand(wire(input));
        return entry.support !== "portable"
          ? { accepted: true, normalizedJson: JSON.stringify(parsed), canonical: canonicalSchedulerCommand(parsed), hash: schedulerCommandHash(parsed) }
          : { command: parsed, canonical: canonicalSchedulerCommand(parsed), hash: schedulerCommandHash(parsed) };
      }
      case "ack": {
        const parsed = parseSchedulerAck(wire(input));
        if (input.largeAckBoundary === true) {
          assert.equal(Buffer.byteLength(wire(input)), SCHEDULER_CONTROL_MAX_BODY);
          const replayCommand = parseSchedulerCommand(JSON.stringify(input.replayCommand));
          const replay = resolveSchedulerReplay(replayCommand, { commandHash: schedulerCommandHash(replayCommand), ack: parsed });
          if (parsed.op !== "tasks.update" || !parsed.result || replay?.op !== "tasks.update" || !replay.result) throw new Error("boundary task outcome required");
          return { ack: { op: parsed.op, state: parsed.state, promptLength: parsed.result.prompt.length, createdAtText: String(parsed.result.createdAt), replayed: replay.replayed } };
        }
        return { ack: parsed };
      }
      case "canonical": return { canonical: canonicalSchedulerJson(input.value) };
      case "replay": {
        const parsed = parseSchedulerCommand(JSON.stringify(input.command));
        const stored = input.savedCommand === null ? null : {
          commandHash: schedulerCommandHash(parseSchedulerCommand(JSON.stringify(input.savedCommand))), ack: parseSchedulerAck(JSON.stringify(input.ack)),
        };
        return { ack: resolveSchedulerReplay(parsed, stored) };
      }
      case "admission": {
        const context = z.object({ epoch: z.number(), nextSeq: z.number(), configFingerprint: z.string() }).strict().parse(input.current);
        guardSchedulerAdmission(parseSchedulerCommand(JSON.stringify(input.command)), context);
        return { admitted: true };
      }
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: { status: error.status, code: error.code, message: error.message } };
  }
}
const sources = ["../src/specialists/scheduler-control-protocol.ts", "../src/specialists/tasks.ts", "../src/errors.ts", "specialist-scheduler-control-protocol-contract.test.ts", "../node_modules/zod/package.json", "../node_modules/zod/v4/core/checks.js", "../node_modules/zod/v4/core/util.js"];
async function sourceHashes(): Promise<Record<string, string>> {
  return Object.fromEntries(await Promise.all(sources.map(async path => [path, createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex")])));
}
test("scheduler control protocol real TS vectors/schema/provenance", async () => {
  // JSON is the cross-language contract: normalize JS -0 to its actual wire representation
  // for both input and the executed TS output. Keep raw lexical tests and canonical hash intact.
  const actual = { schemaVersion: 1, source: "apps/server/src/specialists/scheduler-control-protocol.ts", cases: cases.map(entry => ({ ...entry, input: JSON.parse(JSON.stringify(entry.input)), expected: JSON.parse(JSON.stringify(run(entry))) })) };
  vectorsSchema.parse(actual);
  const schema = { ...z.toJSONSchema(vectorsSchema), $defs: { command: z.toJSONSchema(schedulerCommandSchema), ack: z.toJSONSchema(schedulerAckSchema) } };
  const zodVersion = z.object({ version: z.string() }).parse(JSON.parse(await readFile(new URL("../node_modules/zod/package.json", import.meta.url), "utf8"))).version;
  assert.equal(zodVersion, "4.6.6", "review Zod string bounds before changing recorded provenance");
  if (UPDATE) {
    await mkdir(new URL(".", VECTORS), { recursive: true });
    await writeFile(VECTORS, `${JSON.stringify(actual, null, 2)}\n`);
    await writeFile(new URL("command.schema.json", VECTORS), `${JSON.stringify(schema, null, 2)}\n`);
    await writeFile(new URL("PROVENANCE.json", VECTORS), `${JSON.stringify({ schemaVersion: 1, source: actual.source, generator: "apps/server/test/specialist-scheduler-control-protocol-contract.test.ts", command: "SPECIALIST_SCHEDULER_CONTROL_UPDATE_VECTORS=1 bun test apps/server/test/specialist-scheduler-control-protocol-contract.test.ts", zodVersion, sourcesSha256: await sourceHashes(), vectorsSha256: createHash("sha256").update(await readFile(VECTORS)).digest("hex") }, null, 2)}\n`);
  } else {
    const stored: unknown = JSON.parse(await readFile(VECTORS, "utf8"));
    vectorsSchema.parse(stored);
    assert.deepEqual(actual, stored);
    assert.deepEqual(JSON.parse(await readFile(new URL("command.schema.json", VECTORS), "utf8")), schema);
    const provenance = z.object({ schemaVersion: z.literal(1), source: z.literal(actual.source), generator: z.string(), command: z.string(), zodVersion: z.literal(zodVersion), sourcesSha256: z.record(z.string(), z.string()), vectorsSha256: z.string() }).strict().parse(JSON.parse(await readFile(new URL("PROVENANCE.json", VECTORS), "utf8")));
    assert.deepEqual(provenance.sourcesSha256, await sourceHashes());
    assert.equal(provenance.vectorsSha256, createHash("sha256").update(await readFile(VECTORS)).digest("hex"));
  }
  const unsupported = actual.cases.filter(entry => entry.support !== "portable");
  assert.equal(unsupported.length, 1);
  for (const entry of unsupported) assert.equal(object(entry.expected).accepted, true, `${entry.name}: TS acceptance/codec gap stays explicit`);
  console.log(`scheduler control: ${actual.cases.length} TS cases; ${unsupported.length} explicit codec discrepancies, not portable parity`);
});

test("negative comparison detects changed expected without editing the vector", () => {
  const entry = cases[0];
  const actual = object(run(entry));
  assert.throws(() => assert.deepEqual(actual, { ...actual, hash: "mutated" }), assert.AssertionError);
});

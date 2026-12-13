/** F5a scheduler mailbox contract only: no route, timer, journal or writer is installed here.
 * The future host discovers applications/bindings/workspaces through its existing stores and
 * reevaluates current controls before effects. configure is an update, never eternal authority.
 * Scheduler epoch/seq form their own domain, independent of the engine owner's FIFO.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { taskInputSchema, taskOwnerSettingsSchema, taskSchema } from "./tasks.js";

export const SCHEDULER_CONTROL_MAX_BODY = 1024 * 1024;
const metadata = z.string().refine(value => value.trim().length > 0 && Buffer.byteLength(value, "utf8") <= 256);
const counter = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const fields = {
  protocol: z.literal(1), reqId: metadata, epoch: counter, seq: counter.min(1), configFingerprint: metadata,
};
const identity = { applicationId: z.string(), taskId: z.string() };
export const schedulerControlsSchema = z.object({
  readOnly: z.boolean(),
  flags: z.object({
    specialistApplications: z.boolean(), scheduledTasks: z.boolean(), taskDryRun: z.boolean(),
    projectsExperience: z.boolean(), taskIsolationReview: z.boolean(),
  }).strict(),
}).strict();
// These are INTERNAL wire schemas. A future facade first applies today's public validation
// (including ownerTaskSettings/advanced/gates), then sends normalized known fields here.
const create = z.object({
  applicationId: z.string(), input: taskInputSchema.strict(),
  options: z.object({ enabled: z.boolean().optional(), owner: taskOwnerSettingsSchema.strict().optional() }).strict().optional(),
}).strict();
const update = z.object({
  ...identity, input: taskInputSchema.partial().extend({ enabled: z.boolean().optional() }).strict(),
  owner: taskOwnerSettingsSchema.strict().optional(),
}).strict();
export const schedulerCommandSchema = z.discriminatedUnion("op", [
  z.object({ ...fields, op: z.literal("scheduler.configure"), payload: schedulerControlsSchema }).strict(),
  z.object({ ...fields, op: z.literal("scheduler.trigger"), payload: z.object(identity).strict() }).strict(),
  z.object({ ...fields, op: z.literal("scheduler.dryRun"), payload: z.object(identity).strict() }).strict(),
  z.object({ ...fields, op: z.literal("scheduler.stop"), payload: z.object({}).strict() }).strict(),
  z.object({ ...fields, op: z.literal("tasks.create"), payload: create }).strict(),
  z.object({ ...fields, op: z.literal("tasks.update"), payload: update }).strict(),
  z.object({ ...fields, op: z.literal("tasks.delete"), payload: z.object(identity).strict() }).strict(),
]);
export type SchedulerControlCommand = z.infer<typeof schedulerCommandSchema>;
export const schedulerControlErrorSchema = z.object({
  status: z.number().int().min(400).max(599), code: z.string().min(1), message: z.string(),
}).strict();
const ackFields = {
  ...fields, state: z.enum(["admitted", "pending", "completed", "uncertain"]), replayed: z.boolean(),
  runId: z.string().uuid().optional(), error: schedulerControlErrorSchema.optional(),
};
const triggerResult = z.object({ ok: z.boolean(), detail: z.string().optional() }).strict();
const dryRunResult = triggerResult.extend({ sessionId: z.string().optional(), workspaceId: z.string().optional() }).strict();
export const schedulerAckSchema = z.discriminatedUnion("op", [
  z.object({ ...ackFields, op: z.literal("scheduler.configure"), result: z.object({ ready: z.boolean() }).strict().optional() }).strict(),
  z.object({ ...ackFields, op: z.literal("scheduler.stop"), result: z.object({ drained: z.boolean() }).strict().optional() }).strict(),
  z.object({ ...ackFields, op: z.literal("scheduler.trigger"), result: triggerResult.optional() }).strict(),
  z.object({ ...ackFields, op: z.literal("scheduler.dryRun"), result: dryRunResult.optional() }).strict(),
  z.object({ ...ackFields, op: z.literal("tasks.create"), result: taskSchema.optional() }).strict(),
  z.object({ ...ackFields, op: z.literal("tasks.update"), result: taskSchema.optional() }).strict(),
  z.object({ ...ackFields, op: z.literal("tasks.delete"), result: taskSchema.optional() }).strict(),
]).superRefine((ack, ctx) => {
  const run = ack.op === "scheduler.trigger" || ack.op === "scheduler.dryRun";
  if (run !== (ack.runId !== undefined)) ctx.addIssue({ code: "custom", message: "Invalid command run identity" });
  const result = ack.result !== undefined;
  const error = ack.error !== undefined;
  if (ack.state === "completed" ? result === error : result || error) {
    ctx.addIssue({ code: "custom", message: "Invalid command outcome" });
  }
});
export type SchedulerControlAck = z.infer<typeof schedulerAckSchema>;

function invalid(): ApiError { return new ApiError(400, "invalid_payload", "Invalid scheduler control payload"); }
function boundedJson(text: string): unknown {
  if (Buffer.byteLength(text, "utf8") > SCHEDULER_CONTROL_MAX_BODY) {
    throw new ApiError(413, "payload_too_large", "Scheduler control body exceeds 1 MiB");
  }
  try { const value: unknown = JSON.parse(text); return value; } catch { throw invalid(); }
}
export function parseSchedulerCommand(text: string): SchedulerControlCommand {
  const parsed = schedulerCommandSchema.safeParse(boundedJson(text));
  if (!parsed.success) throw invalid();
  return parsed.data;
}
export function parseSchedulerAck(text: string): SchedulerControlAck {
  return validateAckValue(boundedJson(text));
}
/** Already-decoded internal snapshot: its JSON size may grow through normalization/defaults.
 * Only the raw receiver measures wire bytes; the journal has a separate storage budget.
 */
function validateAckValue(value: unknown): SchedulerControlAck {
  const parsed = schedulerAckSchema.safeParse(value);
  if (!parsed.success) throw invalid();
  return parsed.data;
}

/** Ordinal UTF-16 key order, no locale comparison. Do not rebuild a plain object and rely on
 * JSON.stringify enumeration: integer-looking keys would be reordered, and __proto__ lost.
 * Commands contain only schema-bounded safe integers. ACK task timestamps need not be integers.
 */
export function canonicalSchedulerJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalSchedulerJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalSchedulerJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
export function canonicalSchedulerCommand(command: SchedulerControlCommand): string {
  return canonicalSchedulerJson(command);
}
export function schedulerCommandHash(command: SchedulerControlCommand): string {
  return createHash("sha256").update(canonicalSchedulerCommand(command), "utf8").digest("hex");
}

export type StoredSchedulerReplay = { commandHash: string; ack: SchedulerControlAck };
/** The journal looks up reqId BEFORE invoking this pure decision. Existing outcomes are
 * returned before current epoch/config admission guards, without any remote effect. Completed
 * snapshots are immutable: replay only changes replayed. An uncertain reply never means retry.
 */
export function resolveSchedulerReplay(command: SchedulerControlCommand, stored: StoredSchedulerReplay | null): SchedulerControlAck | null {
  if (!stored) return null;
  if (stored.ack.reqId !== command.reqId || stored.commandHash !== schedulerCommandHash(command)) {
    throw new ApiError(409, "req_id_conflict", "Scheduler request id was already used for a different command");
  }
  return validateAckValue({ ...stored.ack, replayed: true });
}

/** New-admission guards only. A durable reqId replay is resolved first. These counters never
 * share the engine FIFO, and this helper installs no ownership/configuration itself.
 */
export function guardSchedulerAdmission(command: SchedulerControlCommand, current: { epoch: number; nextSeq: number; configFingerprint: string }): void {
  if (command.epoch !== current.epoch) throw new ApiError(409, "stale_epoch", "Scheduler epoch is not current");
  if (command.seq !== current.nextSeq) throw new ApiError(409, "sequence_conflict", "Scheduler sequence is not next");
  if (command.configFingerprint !== current.configFingerprint) throw new ApiError(409, "config_mismatch", "Scheduler configuration is not current");
}

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { specialistDirectory } from "./store.js";
import type { ServerConfig } from "../types.js";

/** Recurring work per specialist application. Storage mirrors proposals.ts (one JSON file per
 *  application, atomic writes, strict validation, hard limits); full run evidence goes to the
 *  project workspace (comex/tareas/) from scheduler.ts. Every read-modify-write here is
 *  serialized per application: bun is single-threaded but the awaits between read and write are
 *  exactly where a concurrent route/scheduler/tool mutation would otherwise lose updates. */

const uniqueDays = z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(days => new Set(days).size === days.length, "daysOfWeek no puede tener días repetidos");

export const scheduleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("interval"), everyMinutes: z.number().int().min(1).max(43_200) }),
  z.object({ kind: z.literal("daily"), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }),
  z.object({ kind: z.literal("weekly"), daysOfWeek: uniqueDays, hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }),
  // Monthly closes (a balance, a report) are an everyday cadence; "every 43200 minutes" is not.
  // Day 31 in a 30-day month runs on the last day of that month.
  z.object({ kind: z.literal("monthly"), dayOfMonth: z.number().int().min(1).max(31), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }),
  z.object({ kind: z.literal("once"), at: z.number().int() }),
]);
export type SpecialistSchedule = z.infer<typeof scheduleSchema>;

/** A task can pin the model each run uses; without it the engine's default applies. */
export const taskModelSchema = z.object({
  providerID: z.string().trim().min(1).max(120),
  modelID: z.string().trim().min(1).max(200),
}).strict();
export type SpecialistTaskModel = z.infer<typeof taskModelSchema>;

export const taskPermissionModeSchema = z.enum(["auto", "manual"]);
export type TaskPermissionMode = z.infer<typeof taskPermissionModeSchema>;

/** Settings only the person may choose, through owner routes. They are not part of
 *  `taskInputSchema`, so agent tools, proposals and imported bundles can never set them. */
export const taskOwnerSettingsSchema = z.object({
  workspaceId: z.string().min(1).max(200).nullable().optional(),
  permissionMode: taskPermissionModeSchema.optional(),
  isolation: z.boolean().optional(),
});
export type TaskOwnerSettings = z.infer<typeof taskOwnerSettingsSchema>;

export const taskSchema = z.object({
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  schedule: scheduleSchema,
  model: taskModelSchema.nullable().default(null),
  enabled: z.boolean(),
  catchUp: z.boolean().default(true),
  /** The project (workspace) the task runs in; null runs in the application's first project. */
  workspaceId: z.string().nullable().default(null),
  /** "auto": the scheduler approves the run's permission requests itself; "manual": they wait
   *  for the person (command center, chat). Tasks the person did not set explicitly (older
   *  tasks, agent-created, accepted proposals, imports) are "manual". */
  permissionMode: taskPermissionModeSchema.default("manual"),
  /** With taskIsolationReview on, whether this task's runs work in an isolated copy. */
  isolation: z.boolean().default(true),
  createdAt: z.number(),
  updatedAt: z.number(),
  nextRunAt: z.number().nullable(),
  lastRunAt: z.number().nullable(),
  /** The last outcome the scheduler observed; "running" while a dispatch is in flight. */
  lastStatus: z.enum(["ok", "failed", "blocked", "running", "skipped"]).nullable(),
  runs: z.number().int().nonnegative(),
  /** Claim written before dispatch and cleared when the run is observed to finish. */
  running: z.object({
    workspaceId: z.string(),
    sessionId: z.string().nullable(),
    startedAt: z.number(),
    mode: z.enum(["scheduled", "manual"]),
    /** Occurrences skipped by a restart or a long pause; coalesced into this one run. */
    missed: z.number().int().nonnegative(),
    /** Workspace-relative evidence file for this run; written once dispatched. */
    evidencePath: z.string().nullable().default(null),
    /** One "skipped_overlap" log line per claimed run, not one per tick. */
    skippedLogged: z.boolean().default(false),
    /** Isolated copy the run works in (taskIsolationReview); null when it writes to the project. */
    isolationId: z.string().nullable().default(null),
  }).nullable(),
});
export type SpecialistTask = z.infer<typeof taskSchema>;

export const runSchema = z.object({
  at: z.number(),
  mode: z.enum(["scheduled", "manual"]),
  missed: z.number().int().nonnegative(),
  workspaceId: z.string(),
  sessionId: z.string().nullable(),
  status: z.enum(["dispatched", "ok", "failed", "blocked", "skipped_overlap", "skipped_missed"]),
  detail: z.string().max(2000).nullable(),
  /** Isolated copy whose changes wait for review (taskIsolationReview). */
  isolationId: z.string().nullable().default(null),
  /** When the run was observed to finish (epoch ms). Null for entries written before this field
   *  and for outcomes logged without a run (blocked, skipped), which end when they are logged. */
  finishedAt: z.number().int().nullable().default(null),
});
/** Input shape: `isolationId` may be omitted by writers (it defaults to null). */
export type SpecialistTaskRun = z.input<typeof runSchema>;

export const taskInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(8000),
  schedule: scheduleSchema,
  model: taskModelSchema.nullable().optional(),
  catchUp: z.boolean().optional(),
});
export type SpecialistTaskInput = z.infer<typeof taskInputSchema>;

export const TASK_LIMIT = 20;
const RUN_LOG_LIMIT = 20;

const failure = (message: string) => new ApiError(422, "invalid_task", message);
const tasksFile = (config: Pick<ServerConfig, "configPath">, id: string) => join(specialistDirectory(config), id, "tasks.json");
const TASK_ID = /^task_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Task ids come from URLs too; only a generated id may name a run log, so a
 * decoded `../` can never point outside the application's tasks folder. */
export const isTaskId = (taskId: string) => TASK_ID.test(taskId);
const runLogFile = (config: Pick<ServerConfig, "configPath">, id: string, taskId: string) => {
  if (!isTaskId(taskId)) throw new ApiError(404, "task_not_found", "Esa tarea ya no está.");
  return join(specialistDirectory(config), id, "tasks", `${taskId}.json`);
};

const chains = new Map<string, Promise<unknown>>();
function serialize<T>(id: string, work: () => Promise<T>): Promise<T> {
  const previous = chains.get(id) ?? Promise.resolve();
  const current = previous.then(work, work);
  chains.set(id, current.then(() => undefined, () => undefined));
  return current;
}

/** Parsed-file cache keyed by (mtimeMs, size): the scheduler ticks every few seconds and used to
 *  re-read + re-parse (JSON + Zod per entry) every tasks/run-log file on every tick. A stat is far
 *  cheaper, and any writer — this process (serialized above) or another one — changes mtime/size,
 *  so a stale entry is never served. Callers get shallow copies so they cannot poison the cache. */
type FileCacheEntry<T> = { mtimeMs: number; size: number; value: T[] };
const tasksCache = new Map<string, FileCacheEntry<SpecialistTask>>();
const runsCache = new Map<string, FileCacheEntry<SpecialistTaskRun>>();
const FILE_CACHE_LIMIT = 512;
function remember<T>(cache: Map<string, FileCacheEntry<T>>, path: string, entry: FileCacheEntry<T>) {
  if (cache.size >= FILE_CACHE_LIMIT && !cache.has(path)) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(path, entry);
}
async function statOrNull(path: string) {
  try { return await stat(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
const copyOf = <T extends object>(entries: T[]): T[] => entries.map(entry => ({ ...entry }));

async function writeJson(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(temporary, path);
}

/** The first instant strictly after `from` at which this schedule fires. Null when finished. */
export function nextRun(schedule: SpecialistSchedule, from: number): number | null {
  if (schedule.kind === "once") return schedule.at > from ? schedule.at : null;
  if (schedule.kind === "interval") return from + schedule.everyMinutes * 60_000;
  if (schedule.kind === "monthly") {
    const start = new Date(from);
    // 14 months of lookahead always contains the next occurrence, even in February.
    for (let offset = 0; offset <= 14; offset += 1) {
      const monthStart = new Date(start.getFullYear(), start.getMonth() + offset, 1, schedule.hour, schedule.minute, 0, 0);
      const lastDay = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
      const candidate = new Date(monthStart.getFullYear(), monthStart.getMonth(), Math.min(schedule.dayOfMonth, lastDay), schedule.hour, schedule.minute, 0, 0);
      if (candidate.getTime() > from) return candidate.getTime();
    }
    return null;
  }
  const start = new Date(from);
  for (let day = 0; day <= 7; day++) {
    const candidate = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day, schedule.hour, schedule.minute, 0, 0);
    if (candidate.getTime() <= from) continue;
    if (schedule.kind === "daily" || schedule.daysOfWeek.includes(candidate.getDay())) return candidate.getTime();
  }
  return null;
}

/** The first instant strictly after `from`, anchored to the cadence that produced `due`.
 *  For intervals this matters: advancing from the previous due instant (instead of from whenever
 *  the dispatch happened to run) stops a slow tick from pushing every later run later and later.
 *  Wall-clock schedules (daily/weekly/monthly) are already anchored; a future `due` is kept. */
export function nextRunFrom(schedule: SpecialistSchedule, due: number | null, from: number): number | null {
  if (schedule.kind === "interval") {
    const step = schedule.everyMinutes * 60_000;
    if (due === null) return from + step;
    if (due > from) return due;
    return due + (Math.floor((from - due) / step) + 1) * step;
  }
  if (due !== null && due > from) return due;
  return nextRun(schedule, from);
}

/** Occurrences lost between `due` and `now` (coalesced, never replayed as a burst). */
export function missedOccurrences(schedule: SpecialistSchedule, due: number, now: number): number {
  if (schedule.kind !== "interval") return due < now ? 1 : 0;
  return Math.max(0, Math.floor((now - due) / (schedule.everyMinutes * 60_000)));
}

async function loadTasks(config: Pick<ServerConfig, "configPath">, id: string): Promise<SpecialistTask[]> {
  const path = tasksFile(config, id);
  const info = await statOrNull(path);
  if (!info) { tasksCache.delete(path); return []; }
  const hit = tasksCache.get(path);
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return copyOf(hit.value);
  let parsed: SpecialistTask[];
  try {
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    parsed = Array.isArray(value)
      ? value.flatMap(entry => { try { return [taskSchema.parse(entry)]; } catch { return []; } })
      : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") { tasksCache.delete(path); return []; }
    if (error instanceof SyntaxError) throw new ApiError(409, "tasks_unreadable", "El archivo de tareas de esta aplicación está dañado. Renombra tasks.json en la carpeta de la aplicación para empezar de nuevo.");
    throw error;
  }
  remember(tasksCache, path, { mtimeMs: info.mtimeMs, size: info.size, value: parsed });
  return copyOf(parsed);
}

export function listTasks(config: Pick<ServerConfig, "configPath">, id: string): Promise<SpecialistTask[]> {
  return loadTasks(config, id);
}

/** Atomic read-modify-write by id under the application's serialization chain. */
function mutate(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, edit: (task: SpecialistTask) => SpecialistTask): Promise<SpecialistTask> {
  return serialize(id, async () => {
    const tasks = await loadTasks(config, id);
    const current = tasks.find(task => task.id === taskId);
    if (!current) throw new ApiError(404, "task_not_found", "Esa tarea ya no está.");
    const next = taskSchema.parse({ ...edit(current), updatedAt: Date.now() });
    await writeJson(tasksFile(config, id), tasks.map(task => task.id === taskId ? next : task));
    return next;
  });
}

export async function createTask(config: Pick<ServerConfig, "configPath">, id: string, input: unknown, options: { enabled?: boolean; owner?: TaskOwnerSettings } = {}) {
  const parsed = taskInputSchema.safeParse(input);
  if (!parsed.success) throw failure("Revisa el nombre (1-120), el prompt (1-8000) y el horario de la tarea.");
  const value = parsed.data;
  const owner = taskOwnerSettingsSchema.parse(options.owner ?? {});
  if (value.schedule.kind === "once" && value.schedule.at <= Date.now()) throw failure("La hora de la ejecución única ya pasó; programa una fecha futura.");
  const enabled = options.enabled ?? true;
  return serialize(id, async () => {
    const tasks = await loadTasks(config, id);
    if (tasks.length >= TASK_LIMIT) throw new ApiError(409, "task_limit", `Esta aplicación ya tiene ${TASK_LIMIT} tareas. Borra alguna antes de crear otra.`);
    if (tasks.some(task => task.name === value.name)) throw new ApiError(409, "task_exists", "Ya existe una tarea con ese nombre en esta aplicación.");
    const task: SpecialistTask = {
      id: `task_${randomUUID()}`, name: value.name, prompt: value.prompt, schedule: value.schedule, model: value.model ?? null,
      // Accepted proposals are born PAUSED (the plan's rule): a task that runs unseen once is the
      // recipe for ghost data. Re-enabling recalculates nextRunAt from the current instant.
      catchUp: value.catchUp ?? true, workspaceId: owner.workspaceId ?? null, permissionMode: owner.permissionMode ?? "manual", isolation: owner.isolation ?? true,
      enabled, createdAt: Date.now(), updatedAt: Date.now(),
      nextRunAt: enabled ? nextRun(value.schedule, Date.now()) : null, lastRunAt: null, lastStatus: null, runs: 0, running: null,
    };
    await writeJson(tasksFile(config, id), [task, ...tasks]);
    return task;
  });
}

export async function updateTask(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, input: Partial<SpecialistTaskInput> & { enabled?: boolean }, owner: TaskOwnerSettings = {}) {
  const parsed = taskInputSchema.partial().safeParse(input);
  if (!parsed.success) throw failure("Revisa los campos de la tarea.");
  const ownerPatch = taskOwnerSettingsSchema.safeParse(owner);
  if (!ownerPatch.success) throw failure("Revisa el proyecto, el modo de permisos y la configuración avanzada de la tarea.");
  const settings = ownerPatch.data;
  const patch = {
    ...parsed.data,
    ...(settings.workspaceId !== undefined ? { workspaceId: settings.workspaceId } : {}),
    ...(settings.permissionMode !== undefined ? { permissionMode: settings.permissionMode } : {}),
    ...(settings.isolation !== undefined ? { isolation: settings.isolation } : {}),
  };
  return serialize(id, async () => {
    const tasks = await loadTasks(config, id);
    const current = tasks.find(task => task.id === taskId);
    if (!current) throw new ApiError(404, "task_not_found", "Esa tarea ya no está.");
    if (patch.name !== undefined && patch.name !== current.name && tasks.some(task => task.id !== taskId && task.name === patch.name)) {
      throw new ApiError(409, "task_exists", "Otra tarea de esta aplicación ya usa ese nombre.");
    }
    if (patch.schedule?.kind === "once" && (current.schedule.kind !== "once" || patch.schedule.at !== current.schedule.at) && patch.schedule.at <= Date.now()) {
      throw failure("La hora de la ejecución única ya pasó; programa una fecha futura.");
    }
    const schedule = patch.schedule ?? current.schedule;
    const enabled = input.enabled ?? current.enabled;
    // Editing the schedule or re-enabling recalculates. Pausing clears the slot: a paused task
    // holds no next run (the claim, if any, is what finalize is still observing).
    const next = taskSchema.parse({
      ...current, ...patch, schedule, enabled,
      nextRunAt: enabled ? (patch.schedule !== undefined || current.enabled === false ? nextRun(schedule, Date.now()) : current.nextRunAt) : null,
      updatedAt: Date.now(),
    });
    await writeJson(tasksFile(config, id), tasks.map(task => task.id === taskId ? next : task));
    return next;
  });
}

export function deleteTask(config: Pick<ServerConfig, "configPath">, id: string, taskId: string) {
  return serialize(id, async () => {
    const tasks = await loadTasks(config, id);
    const current = tasks.find(task => task.id === taskId);
    if (!current) throw new ApiError(404, "task_not_found", "Esa tarea ya no está.");
    if (current.running) throw new ApiError(409, "task_running", "La tarea tiene una corrida en curso; espera a que termine o pausala.");
    await writeJson(tasksFile(config, id), tasks.filter(task => task.id !== taskId));
    await rm(runLogFile(config, id, taskId), { force: true }).catch(() => undefined);
    return current;
  });
}

/** F4 run budget: an honest local estimate in time/space (not cloud quota) shown when a person
 *  creates or activates a task — the "AI Usage bar" adapted: the cost here is model time and
 *  snapshot space on this machine. Pure math over the schedule + prompt length. */
export type TaskBudget = {
  runsPerDay: number;
  /** Rough per-run token estimate: prompt size × a few back-and-forth turns of context. */
  estTokensPerRun: number;
  estTokensPerDay: number;
  /** Snapshot growth estimate in MB/day, assuming each run's output is ~2× the prompt size. */
  estSnapshotsMBPerDay: number;
  note: string;
};
export function estimateTaskBudget(task: Pick<SpecialistTask, "prompt" | "schedule">): TaskBudget {
  const runsPerDay = task.schedule.kind === "interval" ? 1440 / task.schedule.everyMinutes
    : task.schedule.kind === "daily" ? 1
    : task.schedule.kind === "weekly" ? 1 / 7
    : task.schedule.kind === "once" ? 0 : 0;
  const estTokensPerRun = Math.round((task.prompt.length / 4) * 8);
  const estSnapshotsMBPerDay = Math.round(((task.prompt.length * 2) * runsPerDay / 1_000_000) * 10) / 10;
  const note = task.schedule.kind === "once"
    ? "Una sola corrida: sin costo recurrente."
    : `≈ ${Math.round(runsPerDay * 10) / 10} corridas/día · ≈ ${(estTokensPerRun * runsPerDay / 1000).toFixed(0)}k tokens/día · ≈ ${estSnapshotsMBPerDay} MB/día de snapshots en el proyecto.`;
  return { runsPerDay: Math.round(runsPerDay * 100) / 100, estTokensPerRun, estTokensPerDay: Math.round(estTokensPerRun * runsPerDay), estSnapshotsMBPerDay, note };
}

/** The scheduler's mutation entry (claim/advance/finish), serialized like the rest. */
export function patchTask(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, edit: (task: SpecialistTask) => SpecialistTask) {
  return mutate(config, id, taskId, edit);
}

export async function listRuns(config: Pick<ServerConfig, "configPath">, id: string, taskId: string): Promise<SpecialistTaskRun[]> {
  if (!isTaskId(taskId)) return [];
  // The run log is history: an unreadable one counts as empty and is rewritten on the next run,
  // so it can never keep a finished task marked as running.
  const path = runLogFile(config, id, taskId);
  try {
    const info = await statOrNull(path);
    if (!info) { runsCache.delete(path); return []; }
    const hit = runsCache.get(path);
    if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return copyOf(hit.value);
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    const parsed = Array.isArray(value)
      ? value.flatMap(entry => { try { return [runSchema.parse(entry)]; } catch { return []; } })
      : [];
    remember(runsCache, path, { mtimeMs: info.mtimeMs, size: info.size, value: parsed });
    return copyOf(parsed);
  } catch { return []; }
}

export function appendRun(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, run: SpecialistTaskRun) {
  return serialize(id, async () => {
    const runs = await listRuns(config, id, taskId);
    const next = [run, ...runs].slice(0, RUN_LOG_LIMIT);
    await writeJson(runLogFile(config, id, taskId), next);
    return next;
  });
}

/** Record which engine session a dispatched entry belongs to (the log must never stay sessionId-less). */
export function identifyRun(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, at: number, sessionId: string) {
  return serialize(id, async () => {
    const runs = await listRuns(config, id, taskId);
    const index = runs.findIndex(run => run.at === at && run.status === "dispatched");
    if (index >= 0) {
      runs[index] = { ...runs[index]!, sessionId };
      await writeJson(runLogFile(config, id, taskId), runs);
    }
    return runs;
  });
}

/** Record the isolated copy a dispatched entry works in (taskIsolationReview). */
export function isolateRun(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, at: number, isolationId: string) {
  return serialize(id, async () => {
    const runs = await listRuns(config, id, taskId);
    const index = runs.findIndex(run => run.at === at && run.status === "dispatched");
    if (index >= 0) {
      runs[index] = { ...runs[index]!, isolationId };
      await writeJson(runLogFile(config, id, taskId), runs);
    }
    return runs;
  });
}

/** Close the dispatched entry created at exactly `at` (never an older orphan). */
export function finishRun(config: Pick<ServerConfig, "configPath">, id: string, taskId: string, at: number, patch: { status: "ok" | "failed" | "blocked" | "skipped_overlap"; detail?: string }) {  return serialize(id, async () => {
    const runs = await listRuns(config, id, taskId);
    const index = runs.findIndex(run => run.at === at && run.status === "dispatched");
    if (index >= 0) {
      runs[index] = { ...runs[index]!, status: patch.status, detail: (patch.detail ?? "").slice(0, 2000) || null, finishedAt: Date.now() };
      await writeJson(runLogFile(config, id, taskId), runs);
    }
    return runs;
  });
}

// Expected values are recorded exclusively by calling the original TS functions below.
// This pure helper contract does not invoke route gates, filesystem or a live scheduler.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { z } from "zod";
import { ApiError } from "../src/errors.js";
import { ownerTaskSettings } from "../src/specialists/projects/tasks-view.js";
import { estimateTaskBudget, scheduleSchema } from "../src/specialists/tasks.js";

const UPDATE = process.env.TASK_FACADE_LOSSLESS_UPDATE_VECTORS === "1";
const SOURCE = "apps/server/src/specialists/projects/tasks-view.ts";
const GENERATOR = "apps/server/test/task-facade-lossless-contract.test.ts";
const VECTORS = new URL("../../../contracts/task-facade-lossless/v1/vectors.json", import.meta.url);
const ownerInputSchema = z.object({ inputText: z.string(), boundWorkspaceIdsText: z.string() }).strict();
const budgetInputSchema = z.object({ inputText: z.string() }).strict();
const expectedSchema = z.discriminatedUnion("accepted", [
  z.object({ accepted: z.literal(true), json: z.string() }).strict(),
  z.object({ accepted: z.literal(false), error: z.object({ kind: z.literal("api"), status: z.number().int(), code: z.string(), message: z.string() }).strict() }).strict(),
]);
const ownerCaseSchema = z.object({ name: z.string().min(1), action: z.literal("owner"), input: ownerInputSchema, expected: expectedSchema }).strict();
const budgetCaseSchema = z.object({ name: z.string().min(1), action: z.literal("budget"), input: budgetInputSchema, expected: expectedSchema }).strict();
const envelopeSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), cases: z.array(z.discriminatedUnion("action", [ownerCaseSchema, budgetCaseSchema])).min(1) }).strict();
type Entry = Omit<z.infer<typeof ownerCaseSchema>, "expected"> | Omit<z.infer<typeof budgetCaseSchema>, "expected">;
const cases: Entry[] = [];
function json(value: unknown): string {
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error("Unserializable fixture");
  return text;
}
function owner(name: string, body: Record<string, unknown>, boundWorkspaceIds: string[] = []): void {
  ownerRaw(name, json(body), json(boundWorkspaceIds));
}
function ownerRaw(name: string, inputText: string, boundWorkspaceIdsText = "[]"): void {
  cases.push({ name, action: "owner", input: { inputText, boundWorkspaceIdsText } });
}
function budget(name: string, prompt: string, schedule: unknown): void {
  cases.push({ name, action: "budget", input: { inputText: json({ prompt, schedule }) } });
}
const strings: [string, string][] = [["high", "\ud800"], ["low", "\udfff"], ["pair", "😀"], ["replacement", "�"], ["literal backslash", "\\ud800"]];
owner("owner empty absent fields", {});
owner("owner explicit null workspace", { workspaceId: null });
owner("owner bound workspace", { workspaceId: "w" }, ["w"]);
owner("owner unbound workspace", { workspaceId: "w" });
owner("owner full ordered settings", { advanced: { isolation: false, catchUp: true }, permissionMode: "auto", workspaceId: "w" }, ["w"]);
owner("owner advanced empty preserves absence", { advanced: {} });
owner("owner flat isolation ignored", { isolation: false });
owner("owner advanced isolation wins flat", { isolation: false, advanced: { isolation: true } });
owner("owner flat invalid isolation ignored", { isolation: "invalid" });
owner("owner binding duplicate entries allowed", { workspaceId: "w" }, ["w", "w"]);
for (const [label, value] of strings) {
  owner(`owner workspace ${label} exactly bound`, { workspaceId: value }, [value]);
  owner(`owner workspace ${label} not bound`, { workspaceId: value });
  owner(`owner workspace ${label} binding after unrelated strings`, { workspaceId: value }, ["unrelated", value, "other"]);
  owner(`owner unknown root key value ${label} stripped`, { [value]: value });
  owner(`owner unknown advanced key value ${label} stripped`, { advanced: { [value]: value, catchUp: true } });
}
for (const [leftLabel, left, rightLabel, right] of [
  ["high", "\ud800", "replacement", "�"], ["low", "\udfff", "high", "\ud800"],
  ["high", "\ud800", "literal", "\\ud800"], ["pair", "😀", "split text", "\\ud83d\\ude00"],
  ["replacement", "�", "high", "\ud800"],
]) owner(`owner binding exact ${leftLabel} versus ${rightLabel}`, { workspaceId: left }, [right]);
for (const [label, unit] of [["ASCII", "x"], ["high", "\ud800"], ["low", "\udfff"], ["pair", "😀"], ["mixed pair", "a😀"]]) {
  for (const count of [199, 200, 201]) {
    // The mixed fixture uses 99 pairs plus a suffix, giving exact code-point boundaries.
    const value = label === "mixed pair" ? unit.repeat(99) + "x".repeat(count - 198) : unit.repeat(count);
    owner(`owner workspace codepoint bound ${label} ${count} linked`, { workspaceId: value }, [value]);
    owner(`owner workspace codepoint bound ${label} ${count} unlinked`, { workspaceId: value });
  }
}
for (const [label, value] of [["spaces around", " w "], ["space only", " "], ["BOM", "\ufeff"], ["NBSP", "\u00a0"], ["NEL", "\u0085"]]) {
  owner(`owner no trim ${label} exact`, { workspaceId: value }, [value]);
  owner(`owner no trim ${label} JS-trim binding`, { workspaceId: value }, [value.trim()]);
}
for (const top of [undefined, true, false, "invalid ignored here"]) {
  for (const advanced of [undefined, true, false]) {
    owner(`owner catchUp extraction top ${String(top)} advanced ${String(advanced)}`, {
      ...(top === undefined ? {} : { catchUp: top }),
      ...(advanced === undefined ? {} : { advanced: { catchUp: advanced } }),
    });
  }
}
for (const mode of ["auto", "manual"]) {
  for (const isolation of [true, false]) owner(`owner permission ${mode} isolation ${isolation}`, { permissionMode: mode, advanced: { isolation } });
}
for (const value of [null, false, true, 0, [], {}, ""]) {
  if (value !== null) owner(`owner invalid workspace type ${json(value)}`, { workspaceId: value });
  owner(`owner invalid permission value ${json(value)}`, { permissionMode: value });
}
for (const value of ["AUTO", " auto ", "other"]) owner(`owner invalid permission text ${json(value)}`, { permissionMode: value });
for (const value of [null, false, 0, "advanced", []]) owner(`owner invalid advanced container ${json(value)}`, { advanced: value });
for (const field of ["catchUp", "isolation"]) {
  for (const value of [null, 0, 1, "false", [], {}]) owner(`owner invalid advanced ${field} ${json(value)}`, { advanced: { [field]: value } });
}
owner("owner invalid advanced precedes missing binding", { workspaceId: "unbound", advanced: { catchUp: "invalid" } });
owner("owner invalid permission precedes missing binding", { workspaceId: "unbound", permissionMode: "invalid" });
owner("owner unknown root and advanced objects stripped", { unused: { nested: [true, false] }, advanced: { unused: { nested: [1] } } });
owner("owner proto root stripped", Object.fromEntries([["__proto__", { catchUp: false }]]));
owner("owner proto advanced stripped", { advanced: Object.fromEntries([["__proto__", { isolation: false }]]) });
ownerRaw("owner duplicate workspace last wins lone", '{"workspaceId":"first","workspaceId":"\\ud800"}', '["\\ud800"]');
ownerRaw("owner escaped duplicate workspace last wins", '{"workspaceId":false,"workspace\\u0049d":"w"}', '["w"]');
ownerRaw("owner duplicate advanced fields last wins", '{"advanced":{"catchUp":"invalid","catchUp":false,"isolation":true,"isolation":false}}');
ownerRaw("owner duplicate advanced object last wins", '{"advanced":null,"advanced":{"catchUp":true}}');
ownerRaw("owner unknown overflow stripped", '{"unused":1e400,"advanced":{"unused":1e400}}');

const schedules: [string, unknown][] = [
  ["interval1", { kind: "interval", everyMinutes: 1 }],
  ["interval7", { kind: "interval", everyMinutes: 7 }],
  ["interval144", { kind: "interval", everyMinutes: 144 }],
  ["interval43200", { kind: "interval", everyMinutes: 43_200 }],
  ["daily", { kind: "daily", hour: 23, minute: 59 }],
  ["weekly one day", { kind: "weekly", daysOfWeek: [0], hour: 1, minute: 2 }],
  ["weekly many days", { kind: "weekly", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], hour: 1, minute: 2 }],
  ["monthly", { kind: "monthly", dayOfMonth: 31, hour: 4, minute: 5 }],
  ["once", { kind: "once", at: 0 }],
];
for (const [label, value] of strings) {
  for (const [scheduleLabel, schedule] of schedules) budget(`budget UTF16 ${label} ${scheduleLabel}`, value.repeat(25), schedule);
}
for (const length of [0, 1, 2, 3, 17, 18, 25, 199, 200, 201, 7999, 8000, 8001, 32_768]) {
  budget(`budget persisted ASCII length ${length} interval1`, "x".repeat(length), { kind: "interval", everyMinutes: 1 });
}
for (const [scheduleLabel, schedule] of schedules) {
  budget(`budget empty persisted prompt ${scheduleLabel}`, "", schedule);
  budget(`budget mixed persisted prompt ${scheduleLabel}`, "a\ud800😀\udfffz".repeat(1701), schedule);
}
budget("budget half token note interval144", "x".repeat(25), { kind: "interval", everyMinutes: 144 });
budget("budget persisted long pairs beyond create bound", "😀".repeat(8001), { kind: "weekly", daysOfWeek: [1, 3, 5], hour: 0, minute: 0 });
budget("budget persisted whitespace counted without trim", " \t\ufeff\u00a0\n ", { kind: "daily", hour: 0, minute: 0 });

const recordSchema = z.record(z.string(), z.unknown());
const bindingsSchema = z.array(z.string());
// Uses the actual production schedule schema solely to type a valid calculation fixture.
const budgetFixtureSchema = z.object({ prompt: z.string(), schedule: scheduleSchema }).strict();
function execute(entry: Entry): z.infer<typeof expectedSchema> {
  try {
    const value: unknown = JSON.parse(entry.input.inputText);
    const output = entry.action === "owner"
      ? ownerTaskSettings(recordSchema.parse(value), bindingsSchema.parse(JSON.parse(entry.input.boundWorkspaceIdsText)))
      : estimateTaskBudget(budgetFixtureSchema.parse(value));
    return { accepted: true, json: json(output) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { accepted: false, error: { kind: "api", status: error.status, code: error.code, message: error.message } };
  }
}
const sourcePaths = [
  "task-facade-lossless-contract.test.ts", "../src/specialists/projects/tasks-view.ts", "../src/specialists/tasks.ts", "../src/errors.ts",
  "../../../packages/types/package.json", "../../../packages/types/src/projects.ts", "../../../packages/types/src/scoped-memory.ts",
  "../node_modules/zod/package.json", "../node_modules/zod/v4/core/checks.js", "../node_modules/zod/v4/core/util.js", "../node_modules/zod/v4/core/schemas.js",
];
async function sourceHashes(): Promise<Record<string, string>> {
  return Object.fromEntries(await Promise.all(sourcePaths.map(async path => [path, createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex")])));
}
test("task facade owner and budget oracle invokes original TS", async () => {
  assert.equal(new Set(cases.map(entry => entry.name)).size, cases.length, "unique fixture names");
  // The package export has a dist fallback: never claim source provenance over stale JS.
  assert.equal(await realpath(fileURLToPath(import.meta.resolve("@openwork/types/projects"))), await realpath(fileURLToPath(new URL("../../../packages/types/src/projects.ts", import.meta.url))), "run with the development or Bun export condition");
  assert.equal(await realpath(fileURLToPath(new URL("../../../packages/types/node_modules/zod/package.json", import.meta.url))), await realpath(fileURLToPath(new URL("../node_modules/zod/package.json", import.meta.url))), "types and server must execute the same hashed Zod package");
  const actual = envelopeSchema.parse({ schemaVersion: 1, source: SOURCE, cases: cases.map(entry => ({ ...entry, expected: execute(entry) })) });
  const schema = z.toJSONSchema(envelopeSchema);
  const digest = z.string().regex(/^[a-f0-9]{64}$/);
  const zodVersion = z.object({ version: z.literal("4.6.6") }).parse(JSON.parse(await readFile(new URL("../node_modules/zod/package.json", import.meta.url), "utf8"))).version;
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
  console.log(`Lossless task facade: ${actual.cases.length} original TS cases, ${actual.cases.filter(entry => entry.expected.accepted).length} accepted, ${actual.cases.filter(entry => !entry.expected.accepted).length} rejected; owner ${actual.cases.filter(entry => entry.action === "owner").length}, budget ${actual.cases.filter(entry => entry.action === "budget").length}; no exclusions`);
});

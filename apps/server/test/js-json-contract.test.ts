// Pure real-TS oracle. No server, timers, model calls or user files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { z } from "zod";
import { canonicalSchedulerJson } from "../src/specialists/scheduler-control-protocol.js";

const UPDATE = process.env.JS_JSON_UPDATE_VECTORS === "1";
const VECTORS = new URL("../../../contracts/js-json/v1/vectors.json", import.meta.url);
const SOURCE = "apps/server/src/specialists/scheduler-control-protocol.ts";
const GENERATOR = "apps/server/test/js-json-contract.test.ts";
const RECORD_COMMAND = "JS_JSON_UPDATE_VECTORS=1 pnpm exec bun test apps/server/test/js-json-contract.test.ts";
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
const unitSchema = z.number().int().min(0).max(65535);
const inputSchema = z.object({
  text: z.string(), sliceStart: z.number().int().nonnegative().optional(), sliceEnd: z.number().int().nonnegative().optional(),
}).strict();
const expectedSchema = z.discriminatedUnion("accepted", [
  z.object({ accepted: z.literal(false) }).strict(),
  z.object({
    accepted: z.literal(true), json: z.string(), canonical: z.string(), hash: sha256Schema, roundtripCanonical: z.string(),
    string: z.object({
      units: z.array(unitSchema), length: z.number().int().nonnegative(), codePoints: z.number().int().nonnegative(),
      trimUnits: z.array(unitSchema), sliceUnits: z.array(unitSchema),
    }).strict().optional(),
  }).strict(),
]);
const caseSchema = z.object({ name: z.string().min(1), input: inputSchema, expected: expectedSchema }).strict();
const vectorsSchema = z.object({ schemaVersion: z.literal(1), source: z.literal(SOURCE), cases: z.array(caseSchema).min(1) }).strict();
type Input = z.infer<typeof inputSchema>;
type Case = Omit<z.infer<typeof caseSchema>, "expected">;
type Expected = z.infer<typeof expectedSchema>;
const cases: Case[] = [];
function add(name: string, text: string, sliceStart?: number, sliceEnd?: number): void {
  cases.push({ name, input: { text, ...(sliceStart === undefined ? {} : { sliceStart }), ...(sliceEnd === undefined ? {} : { sliceEnd }) } });
}

// Raw JSON spelling is intentional: an isolated unit only occurs after JSON.parse,
// never as an unrepresentable string in the outer corpus envelope.
for (const [name, text] of [
  ["empty string", '""'], ["ASCII string", '"abc"'],
  ["lone high minimum", String.raw`"\ud800"`], ["lone high maximum", String.raw`"\udbff"`],
  ["lone low minimum", String.raw`"\udc00"`], ["lone low maximum", String.raw`"\udfff"`],
  ["high high chain", String.raw`"\ud800\udbff"`], ["low low chain", String.raw`"\udc00\udfff"`],
  ["low high chain", String.raw`"\udc00\ud800"`], ["high high low chain", String.raw`"\ud800\ud800\udc00"`],
  ["high low low chain", String.raw`"\ud800\udc00\udfff"`],
  ["surrogates separated by ASCII", String.raw`"a\ud800x\udfffz"`],
  ["paired minimum", String.raw`"\ud800\udc00"`], ["paired maximum", String.raw`"\udbff\udfff"`],
  ["emoji literal", '"😀"'], ["emoji escaped", String.raw`"\ud83d\ude00"`],
  ["emoji uppercase escaped", String.raw`"\uD83D\uDE00"`],
  ["replacement literal", '"�"'], ["replacement escaped", String.raw`"\ufffd"`],
  ["literal backslash u high", String.raw`"\\ud800"`], ["literal backslash u low", String.raw`"\\udfff"`],
  ["NUL", String.raw`"\u0000"`], ["controls and slash", String.raw`"\b\t\n\f\r\u0001\u001f/\/\\\""`],
  ["line separators literal", JSON.stringify("\u2028\u2029")],
  ["line separators escaped", String.raw`"\u2028\u2029"`],
  ["BOM inside string", String.raw`"\ufeffa\ufeff"`],
  ["combining sequence", '"é"'], ["precomposed sequence", '"é"'],
]) add(name, text);

// ECMAScript WhiteSpace + LineTerminator code points; neither U+0085 nor U+200B trims.
const whitespace = [0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff];
for (const point of whitespace) {
  const escaped = `\\u${point.toString(16).padStart(4, "0")}`;
  add(`trim ECMAScript U+${point.toString(16).padStart(4, "0")}`, `"${escaped}x${escaped}"`);
}
const allWhitespace = whitespace.map(point => `\\u${point.toString(16).padStart(4, "0")}`).join("");
add("trim all ECMAScript whitespace around isolated unit", `"${allWhitespace}\\ud800${allWhitespace}"`);
add("trim only ECMAScript whitespace", `"${allWhitespace}"`);
for (const point of [0x0085, 0x180e, 0x200b, 0x2060]) {
  const escaped = `\\u${point.toString(16).padStart(4, "0")}`;
  add(`nonwhitespace U+${point.toString(16).padStart(4, "0")}`, `" ${escaped}x${escaped} "`);
}
add("length and codepoints mixed pairs and singles", String.raw`"a\ud83d\ude00\ud800x\udfff"`);
for (const [name, text, start, end] of [
  ["slice high half", '"😀x"', 0, 1], ["slice low half", '"😀x"', 1, 2],
  ["slice full pair", '"😀x"', 0, 2], ["slice after pair", '"😀x"', 2, 3],
  ["slice mixed splits pair", '"a😀z"', 1, 2], ["slice second pair half with suffix", '"a😀z"', 2, 4],
  ["slice explicit zero end", '"😀"', 0, 0], ["slice end before start", '"😀x"', 2, 1],
  ["slice beyond string", String.raw`"\ud800x"`, 10, 20],
]) add(String(name), String(text), Number(start), Number(end));
add("slice omitted end", String.raw`"a\ud800x"`, 1);

for (const [name, text] of [
  ["null", "null"], ["true", "true"], ["false", "false"],
  ["array mixed surrogates", String.raw`["\ud800","\udc00","😀",null,true,1]`],
  ["nested objects arrays", String.raw`{"z":[{"b":"\ud800","a":["\udfff",{"x":"😀"}]}],"a":null}`],
  ["own proto property", String.raw`{"__proto__":{"marker":"\ud800"},"constructor":1,"toString":2}`],
  ["integer enumeration", '{"10":"ten","2":"two","0":"zero","01":"leading","4294967294":1,"4294967295":2,"a":3}'],
  ["UTF16 ordinal key order", String.raw`{"\ue000":0,"😀":1,"\ud800":2,"\udfff":3,"a":4,"\ud800\udc00":5,"":6}`],
  ["escaped equivalent keys last wins", String.raw`{"a":"first","\u0061":"last","z":0}`],
  ["paired key aliases last wins", String.raw`{"😀":"first","\ud83d\ude00":"last"}`],
  ["surrogate key aliases last wins", String.raw`{"\ud800":"first","\uD800":"last"}`],
  ["duplicates retain first insertion", '{"z":1,"a":2,"z":3,"m":4,"a":5}'],
  ["duplicate own proto last wins", '{"__proto__":1,"z":2,"__proto__":3}'],
  ["duplicate numeric key enumeration", '{"10":1,"a":2,"2":3,"10":4}'],
  ["literal escaped slash key aliases", String.raw`{"/":1,"\/":2}`],
  ["overwritten overflow", '{"x":1e400,"x":1}'],
  ["overflow retained in array and object", '{"positive":1e400,"negative":-1e400,"array":[1e400,-1e400]}'],
  ["JSON whitespace accepted", ' \t\r\n{"x":1}\n\r\t '],
]) add(name, text);
for (const text of [
  "0", "-0", "0.0", "-0e400", "1e0", "1e+21", "1e20", "1e-6", "1e-7", "1e400", "-1e400", "1e-400", "-1e-400",
  "9007199254740991", "9007199254740992", "9007199254740993", "-9007199254740993",
  "1000000000000000128", "333333333.33333329", "1.2345678901234568", "0.0000012345678901234567",
  "2.2250738585072014e-308", "5e-324", "2e-324", "3e-324", "1.7976931348623157e308", "1.7976931348623159e308",
]) add(`Number ${text}`, text);

for (const [name, text] of [
  ["empty", ""], ["whitespace only", " \t\n\r"], ["unexpected literal", "undefined"], ["NaN", "NaN"],
  ["Infinity", "Infinity"], ["leading plus", "+1"], ["leading zero", "01"], ["negative leading zero", "-01"],
  ["decimal missing integer", ".1"], ["decimal missing fraction", "1."], ["exponent missing digits", "1e+"],
  ["incomplete literal", "tru"], ["trailing garbage", "null trailing"], ["two roots", "{} []"],
  ["array trailing comma", "[1,]"], ["object trailing comma", '{"x":1,}'], ["object missing value", '{"x":}'],
  ["object key not quoted", "{x:1}"], ["single quoted string", "'x'"], ["comment", "/*x*/0"],
  ["literal newline string", '"a\nb"'], ["literal NUL string", '"a\u0000b"'],
  ["bad escape", String.raw`"\q"`], ["short unicode escape", String.raw`"\ud80"`],
  ["invalid unicode hex", String.raw`"\uGGGG"`], ["unterminated string", '"x'],
  ["BOM outside string", "\ufeffnull"], ["NBSP outside string", "\u00a0null"],
  ["line separator outside string", "\u2028null"],
  ["malformed overwritten array", '{"x":[1,],"x":1}'],
  ["malformed overwritten exponent", '{"x":1e+,"x":1}'],
  ["malformed overwritten escape", String.raw`{"x":"\q","x":1}`],
]) add(`invalid ${name}`, text);

function units(value: string): number[] {
  return Array.from({ length: value.length }, (_, index) => value.charCodeAt(index));
}
function run(input: Input): Expected {
  let value: unknown;
  try {
    value = JSON.parse(input.text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { accepted: false };
  }
  const json = JSON.stringify(value);
  assert.equal(typeof json, "string", "JSON.parse produces a serializable root");
  if (json === undefined) throw new Error("JSON.parse root unexpectedly stringified to undefined");
  const canonical = canonicalSchedulerJson(value);
  return {
    accepted: true, json, canonical, hash: createHash("sha256").update(canonical).digest("hex"),
    roundtripCanonical: canonicalSchedulerJson(JSON.parse(json)),
    ...(typeof value === "string" ? { string: {
      units: units(value), length: value.length, codePoints: [...value].length, trimUnits: units(value.trim()),
      sliceUnits: units(value.slice(input.sliceStart ?? 0, input.sliceEnd ?? value.length)),
    } } : {}),
  };
}

// The JSON envelope must remain readable by an ordinary UTF-8 JSON implementation.
// Isolated units are represented only by numeric arrays or escaped JSON text.
function assertRepresentableStrings(value: unknown): void {
  if (typeof value === "string") {
    for (let index = 0; index < value.length; index++) {
      const unit = value.charCodeAt(index);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        const low = value.charCodeAt(++index);
        assert.ok(low >= 0xdc00 && low <= 0xdfff, "outer envelope contains an isolated high surrogate");
      } else assert.ok(unit < 0xdc00 || unit > 0xdfff, "outer envelope contains an isolated low surrogate");
    }
  } else if (Array.isArray(value)) {
    for (const item of value) assertRepresentableStrings(item);
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      assertRepresentableStrings(key);
      assertRepresentableStrings(item);
    }
  }
}
const sources = [
  "js-json-contract.test.ts", "../src/specialists/scheduler-control-protocol.ts", "../src/specialists/tasks.ts", "../src/errors.ts",
  "../node_modules/zod/package.json", "../node_modules/zod/v4/core/checks.js", "../node_modules/zod/v4/core/util.js", "../node_modules/zod/v4/core/schemas.js",
];
async function sourceHashes(): Promise<Record<string, string>> {
  return Object.fromEntries(await Promise.all(sources.map(async path => [path, createHash("sha256").update(await readFile(new URL(path, import.meta.url))).digest("hex")])));
}
const provenanceSchema = z.object({
  schemaVersion: z.literal(1), source: z.literal(SOURCE), generator: z.literal(GENERATOR), command: z.literal(RECORD_COMMAND),
  zodVersion: z.literal("4.6.6"), sourcesSha256: z.record(z.string(), sha256Schema), vectorsSha256: sha256Schema,
}).strict();
test("JS JSON real TS vectors schema and provenance", async () => {
  assert.equal(new Set(cases.map(entry => entry.name)).size, cases.length, "case names are unique");
  const actual = { schemaVersion: 1, source: SOURCE, cases: cases.map(entry => ({ ...entry, expected: run(entry.input) })) };
  vectorsSchema.parse(actual);
  assertRepresentableStrings(actual);
  const schema = z.toJSONSchema(vectorsSchema);
  const zodVersion = z.object({ version: z.string() }).parse(JSON.parse(await readFile(new URL("../node_modules/zod/package.json", import.meta.url), "utf8"))).version;
  assert.equal(zodVersion, "4.6.6", "review provenance and schema before changing Zod");
  if (UPDATE) {
    await mkdir(new URL(".", VECTORS), { recursive: true });
    await writeFile(VECTORS, `${JSON.stringify(actual, null, 2)}\n`);
    await writeFile(new URL("vectors.schema.json", VECTORS), `${JSON.stringify(schema, null, 2)}\n`);
    const provenance = provenanceSchema.parse({
      schemaVersion: 1, source: SOURCE, generator: GENERATOR, command: RECORD_COMMAND, zodVersion,
      sourcesSha256: await sourceHashes(), vectorsSha256: createHash("sha256").update(await readFile(VECTORS)).digest("hex"),
    });
    await writeFile(new URL("PROVENANCE.json", VECTORS), `${JSON.stringify(provenance, null, 2)}\n`);
  } else {
    const stored: unknown = JSON.parse(await readFile(VECTORS, "utf8"));
    vectorsSchema.parse(stored);
    assertRepresentableStrings(stored);
    assert.deepEqual(actual, stored);
    assert.deepEqual(JSON.parse(await readFile(new URL("vectors.schema.json", VECTORS), "utf8")), schema);
    const provenance = provenanceSchema.parse(JSON.parse(await readFile(new URL("PROVENANCE.json", VECTORS), "utf8")));
    assert.deepEqual(provenance.sourcesSha256, await sourceHashes());
    assert.equal(provenance.vectorsSha256, createHash("sha256").update(await readFile(VECTORS)).digest("hex"));
  }
  const accepted = actual.cases.filter(entry => entry.expected.accepted).length;
  console.log(`JS JSON: ${actual.cases.length} actual TS cases; ${accepted} accepted, ${actual.cases.length - accepted} syntax rejections; no support exclusions`);
});

test("negative comparison detects changed canonical hash without editing vectors", () => {
  const actual = run(cases[0].input);
  assert.ok(actual.accepted);
  assert.throws(() => assert.deepEqual(actual, { ...actual, hash: "0".repeat(64) }), assert.AssertionError);
});

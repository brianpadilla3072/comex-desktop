import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

// Contract vectors shared with crates/video-studio (Rust): contracts/video-studio/v1.
// Each case runs the real script as a CLI in a scratch folder. ffmpeg, ffprobe and
// whisper-cli are replaced by recorders on PATH, and child_process.spawn is replaced in
// the render orchestrator, so no media tool, browser or server ever starts.
// Run: node --test pack/tests/video-scripts-contract.test.mjs

const here = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.resolve(here, "..", "skills");
const vectorsDir = path.resolve(here, "..", "..", "contracts", "video-studio", "v1");
const load = (name) => JSON.parse(fs.readFileSync(path.join(vectorsDir, name), "utf8"));


const FAKE_FFMPEG = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(["ffmpeg", ...args]) + "\\n");
if (args.includes("ebur128") || args.some((a) => a.startsWith("ebur128"))) {
  const f = process.env.FAKE_LUFS_STATE;
  let k = 0; if (f && fs.existsSync(f)) k = Number(fs.readFileSync(f, "utf8"));
  if (f) fs.writeFileSync(f, String(k + 1));
  const list = (process.env.FAKE_LUFS || "-20.0").split(",");
  const v = list[Math.min(k, list.length - 1)];
  process.stderr.write("  Integrated loudness:\\n    I:         " + v + " LUFS\\n  True peak:\\n    Peak:      " + (process.env.FAKE_PEAK || "-2.0") + " dBFS\\n");
  process.exit(0);
}
const last = args[args.length - 1];
if (last && last !== "-" && /\\.(wav|mp4)$/.test(last)) { fs.mkdirSync(require("node:path").dirname(last), { recursive: true }); fs.writeFileSync(last, "FAKEAUDIO"); }
`;
const FAKE_FFPROBE = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(["ffprobe", ...process.argv.slice(2)]) + "\\n");
if (process.env.FAKE_PROBE_FAIL) { process.stderr.write(process.env.FAKE_PROBE_FAIL + "\\n"); process.exit(1); }
process.stdout.write(process.env.FAKE_PROBE || "{}");
`;
const FAKE_WHISPER = `#!/usr/bin/env node
const fs = require("node:fs");
const a = process.argv.slice(2);
const audio = a[a.indexOf("-f") + 1];
const of = a[a.indexOf("-of") + 1];
fs.copyFileSync(audio + ".json", of + ".json");
`;

const SPAWN_FAKE = `const cp = require("node:child_process");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
cp.spawn = (cmd, args) => {
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify([cmd === process.execPath ? "<node>" : cmd, ...args]) + "\\n");
  const e = new EventEmitter();
  e.stderr = new EventEmitter();
  setImmediate(() => e.emit("close", Number(process.env.FAKE_SPAWN_CODE || 0)));
  return e;
};
`;

const TS = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;

function walk(dir, base = dir, out = {}) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out[path.relative(base, p).split(path.sep).join("/")] = fs.readFileSync(p, "utf8");
  }
  return out;
}

function sub(value, root, back) {
  if (typeof value === "string") return back ? value.split(root).join("{{ROOT}}") : value.split("{{ROOT}}").join(root);
  if (Array.isArray(value)) return value.map((v) => sub(v, root, back));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sub(v, root, back)]));
  return value;
}

function parseMaybe(text) {
  try { return JSON.parse(text); } catch { return { text }; }
}

/** Runs one CLI case against a scratch dir. Returns { exit, stdout, stderr, files, log }. */
function runCase(c) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "video-scripts-contract-"));
  const real = path.join(fs.realpathSync(root), "proj");
  fs.mkdirSync(real);
  try {
    for (const [rel, content] of Object.entries(c.files ?? {})) {
      const target = path.join(real, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, sub(content, real, false));
    }
    for (const rel of c.dirs ?? []) fs.mkdirSync(path.join(real, rel), { recursive: true });
    const bin = path.join(real, ".fakebin");
    fs.mkdirSync(bin);
    for (const [name, src] of [["ffmpeg", FAKE_FFMPEG], ["ffprobe", FAKE_FFPROBE], ["whisper-fake", FAKE_WHISPER]]) {
      fs.writeFileSync(path.join(bin, name), src);
      fs.chmodSync(path.join(bin, name), 0o755);
    }
    const log = path.join(real, ".fakelog");
    fs.writeFileSync(path.join(real, ".spawnfake.cjs"), SPAWN_FAKE);
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: real,
      FAKE_LOG: log,
      ...(c.spawnFake ? { NODE_OPTIONS: `--require=${path.join(real, ".spawnfake.cjs")}` } : {}),
      FAKE_LUFS_STATE: path.join(real, ".fakelufs"),
      ...Object.fromEntries(Object.entries(c.env ?? {}).map(([k, v]) => [k, sub(v, real, false)])),
    };
    const args = sub(c.args ?? [], real, false);
    const res = spawnSync("node", [path.join(PACK, c.script), ...args], { cwd: real, env, encoding: "utf8" });
    const all = walk(real);
    const files = {};
    const norm = (t) => sub(t, real, true).replace(TS, "<ts>").replace(/"recordedAt": "\d{4}-\d\d-\d\d"/g, '"recordedAt": "<date>"');
    for (const rel of c.capture ?? []) if (rel in all) files[rel] = parseMaybe(norm(all[rel]));
    let logLines = [];
    if (fs.existsSync(log)) logLines = fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => sub(JSON.parse(l), real, true).map((x) => (typeof x === "string" ? x.split(PACK).join("{{PACK}}") : x)));
    return {
      exit: res.status,
      stdout: parseMaybe(norm(res.stdout)),
      stderr: norm(res.stderr),
      files,
      ...(c.log ? { log: logLines } : {}),
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// stderr of the render orchestrator carries elapsed seconds; compare the rest only.
const SKIP_STDERR = new Set(["render-plan.json"]);

for (const file of [
  "validate-project.json", "durations-to-cue.json", "word-budget.json", "storyboard-to-lines.json",
  "plan-sfx.json", "words.json", "hf-check.json", "mix-audio.json", "render-qa.json",
  "library.json", "refs.json", "render-plan.json",
]) {
  const vectors = load(file);
  for (const c of vectors.cases) {
    test(`${file}: ${c.name}`, () => {
      const run = runCase({
        script: vectors.script, args: c.args, files: c.files, dirs: c.dirs, env: c.env, capture: c.capture ?? Object.keys(c.expected.files),
        log: c.logCalls || c.expected.calls !== undefined, spawnFake: c.spawnFake,
      });
      const actual = { exit: run.exit, stdout: run.stdout, ...(run.stderr ? { stderr: run.stderr } : {}), files: run.files, ...(run.log ? { calls: run.log } : {}) };
      const expected = { ...c.expected };
      if (SKIP_STDERR.has(file)) { delete actual.stderr; delete expected.stderr; }
      assert.deepStrictEqual(actual, expected);
    });
  }
}

function extractFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error(`${name} not found`);
}

{
  const vectors = load("render-functions.json");
  const src = fs.readFileSync(path.join(PACK, "video-hyperframes/scripts/hf_render.mjs"), "utf8");
  const parseShard = new Function(`return (${extractFn(src, "parseShard")})`)();
  const resolveWorkers = new Function("os", `${extractFn(src, "resolveWorkers")}; return resolveWorkers;`);
  for (const c of vectors.shardCases) {
    test(`render-functions.json: ${c.name}`, () => {
      let actual;
      try { actual = { ok: parseShard(c.value, c.frameCount) }; } catch (error) { actual = { error: error.message }; }
      assert.deepStrictEqual(actual, c.expected);
    });
  }
  for (const c of vectors.workerCases) {
    test(`render-functions.json: ${c.name}`, () => {
      const value = c.nan ? NaN : c.infinity ? Infinity : c.value === null ? undefined : c.value;
      const fakeOs = { cpus: () => (c.cpus === null ? undefined : Array.from({ length: c.cpus })) };
      assert.equal(resolveWorkers(fakeOs)(value), c.expected);
    });
  }
}

{
  const vectors = load("style-path.json");
  const { resolveStyle } = await import(pathToFileURL(path.join(PACK, "video-hyperframes/scripts/style_path.mjs")).href);
  for (const c of vectors.cases) {
    test(`style-path.json: ${c.name}`, () => {
      const real = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "video-style-contract-")));
      const sub = (s) => (typeof s === "string" ? s.split("{{ROOT}}").join(real) : s);
      const saved = { env: { ...process.env }, cwd: process.cwd() };
      try {
        for (const [rel, content] of Object.entries(c.files)) {
          fs.mkdirSync(path.dirname(path.join(real, rel)), { recursive: true });
          fs.writeFileSync(path.join(real, rel), content);
        }
        fs.mkdirSync(path.join(real, "cwd"), { recursive: true });
        fs.mkdirSync(path.join(real, "home"), { recursive: true });
        process.chdir(path.join(real, "cwd"));
        delete process.env.HF_STYLE_LIBRARY;
        delete process.env.VIDEO_LIBRARY;
        process.env.HOME = path.join(real, "home");
        for (const [k, v] of Object.entries(c.env)) process.env[k] = sub(v);
        const result = resolveStyle(sub(c.value), sub(c.projectDir));
        assert.equal(result === null ? null : result.split(real).join("{{ROOT}}"), c.expected);
      } finally {
        process.chdir(saved.cwd);
        for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
        Object.assign(process.env, saved.env);
        fs.rmSync(real, { recursive: true, force: true });
      }
    });
  }
}

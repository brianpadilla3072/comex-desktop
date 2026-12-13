// Contract recorder/replayer for the REAL TS exporter. ZIP equality is entry-name/content
// equality, including generated manifest files[] order; whole-ZIP bytes are never expected.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdir, open, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unzipSync } from "fflate";
import { z } from "zod";
import { ApiError } from "../src/errors.js";
import { designHtmlArchive } from "../src/designs/html-archive.js";

const vectorsUrl = new URL("../../../contracts/design-html-archive/v1/vectors.json", import.meta.url);
const provenanceUrl = new URL("PROVENANCE.json", vectorsUrl);
const scratch = "/tmp/opencode/rust-design-html/contract-ts";
const update = process.env.DESIGN_HTML_ARCHIVE_UPDATE_VECTORS === "1";
const inputSchema = z.object({
  name: z.string(), designId: z.string().optional(), manifest: z.unknown().optional(),
  files: z.record(z.string(), z.union([z.string(), z.object({bytes:z.array(z.number().int().min(0).max(255))}).strict()])),
  links: z.record(z.string(),z.string()).optional(), sparseBytes: z.number().int().positive().optional(),
  legacy: z.boolean().optional(),
}).strict();
const entrySchema = z.union([z.object({bytes:z.array(z.number().int().min(0).max(255))}).strict(),z.object({zeroBytes:z.number().int().positive()}).strict()]);
const expectedSchema = z.union([
  z.object({fileName:z.string(), entries:z.record(z.string(),entrySchema)}).strict(),
  z.object({error:z.object({status:z.number().int(),code:z.string(),message:z.string()}).strict()}).strict(),
]);
const vectorSchema = z.object({contract:z.literal("openwork.design-html-archive"),version:z.literal(1),
  provenance:z.object({source:z.string(),comparison:z.string()}).strict(),
  cases:z.array(z.object({input:inputSchema,expected:expectedSchema}).strict()).min(1),
}).strict();
type Input = z.infer<typeof inputSchema>;
const sources = ["../src/designs/html-archive.ts","../src/designs/system-generators.ts","../src/designs/system-views.ts","../src/designs/store.ts","../../../packages/types/src/designs.ts","design-html-archive-contract.test.ts"];
async function sourceHashes() {
  const hashes: Record<string,string> = {};
  for (const path of sources) hashes[path]=createHash("sha256").update(await readFile(new URL(path,import.meta.url))).digest("hex");
  return hashes;
}
async function record(input: Input) {
  const root=join(scratch,input.name);
  const dir=join(root,input.legacy ? "comex" : "proyecto","diseno","sample");
  await rm(root,{recursive:true,force:true});
  await mkdir(dir,{recursive:true});
  try {
    if(input.manifest!==undefined) await writeFile(join(dir,"design.json"),typeof input.manifest === "string" ? input.manifest : JSON.stringify(input.manifest));
    for(const [path,body] of Object.entries(input.files)) {
      assert.ok(!path.startsWith("/") && !path.split("/").includes(".."),"fixture stays in own scratch");
      await mkdir(dirname(join(dir,path)),{recursive:true});
      await writeFile(join(dir,path),typeof body === "string" ? body : Uint8Array.from(body.bytes));
    }
    for(const [path,target] of Object.entries(input.links??{})) await symlink(target,join(dir,path));
    if(input.sparseBytes) { const file=await open(join(dir,"large.bin"),"w"); try { await file.truncate(input.sparseBytes); } finally { await file.close(); } }
    try {
      const archive=await designHtmlArchive(root,input.designId??"sample");
      const entries: Record<string,z.infer<typeof entrySchema>> = {};
      for (const [path,bytes] of Object.entries(unzipSync(archive.bytes))) {
        entries[path]=path.endsWith("/large.bin") && input.sparseBytes ? {zeroBytes:bytes.length} : {bytes:Array.from(bytes)};
        if(path.endsWith("/large.bin") && input.sparseBytes) assert.ok(bytes.every(byte=>byte===0));
      }
      return {fileName:archive.fileName,entries};
    } catch(error) {
      if (!(error instanceof ApiError)) throw error;
      return {error:{status:error.status,code:error.code,message:error.message}};
    }
  } finally { await rm(root,{recursive:true,force:true}); }
}

test("HTML archive contract executes TS including system output and existing overrides",async()=>{
  const stored=vectorSchema.parse(JSON.parse(await readFile(vectorsUrl,"utf8")));
  if(!update) {
    const provenance=z.object({version:z.literal(1),sourcesSha256:z.record(z.string(),z.string()),vectorsSha256:z.string()}).strict().parse(JSON.parse(await readFile(provenanceUrl,"utf8")));
    assert.deepEqual(provenance.sourcesSha256,await sourceHashes(),"source drift; regenerate from real TS");
    assert.deepEqual(JSON.parse(await readFile(new URL("vectors.schema.json",vectorsUrl),"utf8")),z.toJSONSchema(vectorSchema));
    assert.equal(provenance.vectorsSha256,createHash("sha256").update(await readFile(vectorsUrl)).digest("hex"));
  }
  // New inputs are materialized only by the real TS recorder, never by hand-editing expected.
  if(update) {
    const system=stored.cases.find(item=>item.input.name==="system-v2"); assert.ok(system);
    const slides=stored.cases.find(item=>item.input.name==="slides"); assert.ok(slides);
    for(const input of [
      {...system.input,name:"system-collation",files:{...system.input.files,"a.txt":"a","A.txt":"A","á.txt":"á","_x":"x","-x":"x","z.txt":"z","ñ.txt":"ñ","n.txt":"n","😀.txt":"emoji","中.txt":"CJK","α.txt":"Greek"}},
      {...system.input,name:"system-inherited-family-existing-manifest",files:{"manifest.json":"EXISTING MANIFEST","tokens.json":JSON.stringify({
        format:"openwork.design-tokens",version:2,type:{families:{valueOf:"Owned family"},groups:Object.getOwnPropertyNames(Object.prototype).map((family,index)=>({name:`Group ${index}`,family,styles:[{name:`Style ${index}`,fontSize:"16px"}]}))},
      })}},
      {...system.input,name:"system-proto-theme-existing-manifest",files:{"manifest.json":"EXISTING MANIFEST","tokens.json":JSON.stringify({
        format:"openwork.design-tokens",version:2,color:{tokens:[{name:"Primary",value:JSON.parse('{"__proto__":"#bad","light":"#fff"}')} ]},
      })}},
      {...slides.input,name:"legacy-root",legacy:true},
      {...system.input,name:"tokens-symlink-generation",files:{"actual-tokens.json":system.input.files["tokens.json"]},links:{"tokens.json":"actual-tokens.json"}},
      {...slides.input,name:"manifest-symlink-rejected",files:{"actual-manifest.json":typeof slides.input.manifest==="string" ? slides.input.manifest : JSON.stringify(slides.input.manifest)},manifest:undefined,links:{"design.json":"actual-manifest.json"}},
    ]) {
      if(!stored.cases.some(item=>item.input.name===input.name)) stored.cases.push({input:inputSchema.parse(input),expected:expectedSchema.parse(await record(inputSchema.parse(input)))});
    }
  }
  for(const entry of stored.cases) {
    const actual=expectedSchema.parse(await record(entry.input));
    if(update) entry.expected=actual;
    else assert.deepEqual(actual,entry.expected,entry.input.name);
  }
  if(update) {
    await writeFile(vectorsUrl,`${JSON.stringify(stored,null,2)}\n`);
    await writeFile(new URL("vectors.schema.json",vectorsUrl),`${JSON.stringify(z.toJSONSchema(vectorSchema),null,2)}\n`);
    await writeFile(provenanceUrl,`${JSON.stringify({version:1,sourcesSha256:await sourceHashes(),vectorsSha256:createHash("sha256").update(await readFile(vectorsUrl)).digest("hex")},null,2)}\n`);
  }
});

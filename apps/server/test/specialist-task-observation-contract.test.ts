// Source of truth: execute the REAL scheduler tick/observe/permissions against scratch stores.
// Expectations are never authored by Rust; every HTTP boundary includes the durable snapshot.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { applicationInput, specialistDirectory, specialistStore } from "../src/specialists/store.js";
import { listRuns, listTasks, taskSchema, runSchema } from "../src/specialists/tasks.js";
import { createSpecialistScheduler } from "../src/specialists/scheduler.js";
import { ApiError } from "../src/errors.js";
import type { ServerConfig } from "../src/types.js";

const ROOT="/tmp/opencode/rust-f5a-observe";
const URL_VECTORS=new URL("../../../contracts/specialist-task-runtime/v1/observation.json",import.meta.url);
const UPDATE=process.env.SPECIALIST_TASK_OBSERVATION_UPDATE_VECTORS==="1";
const NOW=1_767_268_800_000;
const ID="task_11111111-1111-4111-8111-111111111111";
const ID2="task_22222222-2222-4222-8222-222222222222";
const projectSchema=z.object({workspaceId:z.string(),live:z.boolean()}).strict();
const appSchema=z.object({id:z.string(),tasks:z.union([z.array(taskSchema.strict()),z.literal("corrupt")]),projects:z.array(projectSchema),extraRuns:z.record(z.string(),z.array(runSchema.strict())).optional()}).strict();
const controlsSchema=z.object({path:z.string(),stopped:z.boolean().optional(),readOnly:z.boolean().optional(),enabled:z.boolean().optional()}).strict();
const stepSchema=z.object({at:z.number().int(),messages:z.unknown(),children:z.unknown(),permissions:z.record(z.string(),z.unknown()),
  failures:z.record(z.string(),z.enum(["http","transport"])),envelope:z.boolean(),controlsAfter:controlsSchema.nullable()}).strict();
const inputSchema=z.object({apps:z.array(appSchema),bootedAt:z.number().int(),steps:z.array(stepSchema).min(1),
  stopped:z.boolean(),readOnly:z.boolean(),enabled:z.boolean(),projectsExperience:z.boolean()}).strict();
const appStateSchema=z.object({tasks:z.union([z.array(taskSchema.strict()),z.object({unreadable:z.literal(true)}).strict()]),runs:z.record(z.string(),z.array(runSchema.strict()))}).strict();
const stateSchema=z.object({apps:z.record(z.string(),appStateSchema),evidence:z.record(z.string(),runSchema.strict())}).strict();
const expectedSchema=z.object({trace:z.array(z.object({workspaceId:z.string(),path:z.string(),method:z.enum(["GET","POST"]),body:z.unknown(),state:stateSchema}).strict()),
  steps:z.array(z.object({result:z.union([z.literal("ok"),z.object({apiError:z.object({status:z.number(),code:z.string(),message:z.string()}).strict()}).strict()]),state:stateSchema}).strict())}).strict();
const vectorSchema=z.object({schemaVersion:z.literal(1),source:z.literal("apps/server/src/specialists/scheduler.ts"),
  cases:z.array(z.object({name:z.string(),input:inputSchema,expected:expectedSchema}).strict()).min(1)}).strict();
type Input=z.infer<typeof inputSchema>;
type Step=z.infer<typeof stepSchema>;
type Case={name:string;input:Input;expected?:unknown};
function task(patch:Record<string,unknown>={}) {return taskSchema.parse({id:ID,name:"Observación local",prompt:"Revisar evidencia local.",schedule:{kind:"interval",everyMinutes:20},model:null,
  enabled:true,catchUp:true,workspaceId:null,permissionMode:"manual",isolation:false,createdAt:NOW-2000,updatedAt:NOW-1000,nextRunAt:NOW+1_200_000,lastRunAt:null,lastStatus:null,runs:0,running:null,...patch});}
function active(patch:Record<string,unknown>={}) {return {workspaceId:"w-a",sessionId:"ses_run",startedAt:NOW-1000,mode:"scheduled",missed:0,evidencePath:`proyecto/tareas/${ID}/runs/active.json`,skippedLogged:false,isolationId:null,...patch};}
function running(patch:Record<string,unknown>={}) {return task({lastRunAt:NOW-1000,lastStatus:"running",runs:1,running:active(),...patch});}
const complete={type:"assistant",time:{completed:NOW},outcome:"completed"};
const step:Step={at:NOW,messages:[complete],children:[],permissions:{},failures:{},envelope:true,controlsAfter:null};
const base:Input={apps:[{id:"a",tasks:[running()],projects:[{workspaceId:"w-a",live:true}]}],bootedAt:NOW-2000,steps:[step],stopped:false,readOnly:false,enabled:true,projectsExperience:true};
const cases:Case[]=[];
function add(name:string,patch:Partial<Input>={},tasks?:z.infer<typeof taskSchema>[],changes:Partial<Step>={}) {cases.push({name,input:{...base,...patch,apps:tasks?[{...base.apps[0],tasks}]:patch.apps??base.apps,steps:patch.steps??[{...step,...changes}]}});}
add("newest assistant completion");
add("bare response",{},undefined,{envelope:false});
add("newest assistant pending beats older completion",{},undefined,{messages:[{type:"user"},{type:"assistant",time:{completed:0}},complete]});
add("latest assistant failed",{},undefined,{messages:[{...complete,outcome:"failed"}]});
add("latest assistant interrupted",{},undefined,{messages:[{...complete,outcome:"interrupted"}]});
add("false error still fails",{},undefined,{messages:[{...complete,error:false}]});
add("null error is successful",{},undefined,{messages:[{...complete,error:null}]});
add("no assistant",{},undefined,{messages:[{type:"user",time:{completed:NOW}}]});
add("message payload not array",{},undefined,{messages:{items:[complete]}});
add("completion numeric string",{},undefined,{messages:[{type:"assistant",time:{completed:" 0x1 "}}]});
add("completion true",{},undefined,{messages:[{type:"assistant",time:{completed:true}}]});
for(const [name,completed]of [["large hex","0x10000000000000000"],["large binary",`0b1${"0".repeat(80)}`],["large octal",`0o1${"0".repeat(30)}`],["NaN","NaN"],["Infinity","Infinity"],["decimal overflow","1e999"],["signed radix invalid","-0x1"],["inf alias invalid","inf"]])add(`completion ${name}`,{},undefined,{messages:[{type:"assistant",time:{completed}}]});
add("completion empty array is zero",{},undefined,{messages:[{type:"assistant",time:{completed:[]}}]});
add("completion string zero is zero",{},undefined,{messages:[{type:"assistant",time:{completed:"0"}}]});
add("completion missing time",{},undefined,{messages:[{type:"assistant"}]});
add("fractional startedAt remains observed",{},[running({running:active({startedAt:NOW-1000.5})})],{messages:[]});
add("fractional startedAt completes exact log",{},[running({running:active({startedAt:NOW-1000.5})})]);
add("fractional startedAt times out",{},[running({running:active({startedAt:NOW-900000.5})})]);
add("large negative startedAt times out exactly",{},[running({running:active({startedAt:-1e30})})]);
add("fractional run log distinguishes same integer",{apps:[{...base.apps[0],tasks:[running({running:active({startedAt:NOW-1000.75})})],extraRuns:{[ID]:[runSchema.parse({at:NOW-1000.25,mode:"scheduled",missed:0,workspaceId:"w-a",sessionId:"ses_older",status:"dispatched",detail:null})]}}]});
add("engine unavailable keeps run",{},undefined,{failures:{"/session/ses_run/message?order=desc&limit=10":"http"}});
add("once retires after completion",{},[running({schedule:{kind:"once",at:NOW-1000},nextRunAt:null})]);
add("paused run is still observed",{},[running({enabled:false})]);
add("missing session pending",{},[running({running:active({sessionId:null})})],{messages:[]});
add("missing session timeout",{},[running({running:active({sessionId:null,startedAt:NOW-900001})})]);
add("15min exact is not timed out",{},[running({running:active({startedAt:NOW-900000})})],{messages:[]});
add("15min plus one timeout",{},[running({running:active({startedAt:NOW-900001})})],{messages:[]});
add("manual permission waits beyond 15min",{},[running({running:active({startedAt:NOW-960000})})],{messages:[],permissions:{ses_run:[{id:"p"}]}});
add("manual permission 24h exact waits",{},[running({running:active({startedAt:NOW-86400000})})],{messages:[],permissions:{ses_run:[{id:"p"}]}});
add("manual permission over24h retires",{},[running({running:active({startedAt:NOW-86400001})})],{permissions:{ses_run:[{id:"p"}]}});
add("manual foreign request still waits",{},[running({running:active({startedAt:NOW-960000})})],{messages:[],permissions:{ses_run:[{id:"foreign",sessionID:"unrelated"}]}});
add("auto replies only own and child sessions",{},[running({permissionMode:"auto"})],{children:[{id:"child/ñ",parentID:"ses_run"},{id:"other",parentID:"unrelated"},{bad:true}],permissions:{ses_run:[{id:"root?",sessionID:"ses_run"},{id:"foreign",sessionID:"unrelated"}],"child/ñ":[{id:"child p"},{id:"other-foreign",sessionID:"other"}]}});
add("permission reply failure ignored",{},[running({permissionMode:"auto"})],{permissions:{ses_run:[{id:"p"}]},failures:{"/session/ses_run/permission/p/reply":"transport"}});
add("children unavailable still asks root",{},undefined,{failures:{"/session?parentID=ses_run&limit=50":"http"}});
add("permission list failure uses ordinary timeout",{},[running({running:active({startedAt:NOW-960000})})],{permissions:{ses_run:[{id:"p"}]},failures:{"/session/ses_run/permission":"http"}});
add("projects experience off bypasses permissions",{projectsExperience:false},[running({permissionMode:"auto"})],{permissions:{ses_run:[{id:"p"}]}});
add("overlap logged once across ticks",{steps:[{...step,messages:[]},{...step,at:NOW+10_000,messages:[]}]},[running({nextRunAt:NOW-1000})]);
add("scheduled due catchUp coalesces",{},[task({nextRunAt:NOW-2_500_000})]);
add("fractional due scheduled dispatch",{},[task({nextRunAt:NOW-0.5})]);
add("fractional future not dispatched",{},[task({nextRunAt:NOW+0.5})]);
add("fractional due before boot skips",{},[task({catchUp:false,nextRunAt:NOW-2000.5})]);
add("fractional due over60s skips",{bootedAt:NOW-120000},[task({catchUp:false,nextRunAt:NOW-60000.5})]);
add("fractional overlap is logged",{},[running({nextRunAt:NOW-0.5})],{messages:[]});
add("fractional interval missed dispatch floor",{},[task({nextRunAt:NOW-2_400_000+0.5})]);
add("fractional interval missed skip floor",{},[task({catchUp:false,nextRunAt:NOW-2_400_000+0.5})]);
add("fractional once missed count",{},[task({schedule:{kind:"once",at:NOW-1000},nextRunAt:NOW-0.5})]);
add("huge missed interval claim rejected before effects",{},[task({nextRunAt:-1e30})]);
add("huge missed interval skip log filtered",{},[task({catchUp:false,nextRunAt:-1e30})]);
add("huge negative noninterval due dispatches",{},[task({schedule:{kind:"once",at:NOW-1000},nextRunAt:-1e30})]);
add("huge negative noninterval due skips",{},[task({catchUp:false,schedule:{kind:"once",at:NOW-1000},nextRunAt:-1e30})]);
add("scheduled once claims and advances",{},[task({schedule:{kind:"once",at:NOW-1000},nextRunAt:NOW-1000})]);
add("catchUp false before boot skipped",{},[task({catchUp:false,nextRunAt:NOW-2001})]);
add("catchUp false at boot dispatches",{},[task({catchUp:false,nextRunAt:NOW-2000})]);
add("catchUp false 60s exact dispatches",{bootedAt:NOW-120000},[task({catchUp:false,nextRunAt:NOW-60000})]);
add("catchUp false over60s skipped",{bootedAt:NOW-120000},[task({catchUp:false,nextRunAt:NOW-60001})]);
add("missed once retires",{},[task({catchUp:false,schedule:{kind:"once",at:NOW-10000},nextRunAt:NOW-10000})]);
add("paused due not dispatched",{},[task({enabled:false,nextRunAt:NOW-1000})]);
add("future not dispatched",{},[task()]);
add("scheduled dispatch failure",{},[task({nextRunAt:NOW-1000})],{failures:{"/session":"http"}});
add("scheduled dispatches serially",{},[task({nextRunAt:NOW-1000}),task({id:ID2,name:"Second",nextRunAt:NOW-1000})]);
add("corrupt app does not block next",{apps:[{...base.apps[0],tasks:"corrupt"},{id:"b",tasks:[task({nextRunAt:NOW-1000})],projects:[{workspaceId:"w-b",live:true}]}]});
add("observe completes without project",{apps:[{...base.apps[0],projects:[]}]});
add("observe uses stale bound root",{apps:[{...base.apps[0],projects:[{workspaceId:"w-old",live:true},{workspaceId:"w-a",live:false}]}]});
add("stopped tick is inert",{stopped:true});
add("readOnly tick is inert",{readOnly:true});
add("tasks disabled tick is inert",{enabled:false});
add("stop during read suppresses permission reply",{},[running({permissionMode:"auto"})],{permissions:{ses_run:[{id:"p"}]},controlsAfter:{path:"/session/ses_run/permission",stopped:true}});
add("disabled after create still records failure",{},[task({nextRunAt:NOW-1000})],{controlsAfter:{path:"/session",enabled:false}});
add("stop between apps fences next app",{apps:[base.apps[0],{id:"b",tasks:[task({nextRunAt:NOW-1000})],projects:[{workspaceId:"w-b",live:true}]}]},undefined,{controlsAfter:{path:"/session/ses_run/message?order=desc&limit=10",stopped:true}});

async function evidence(root:string,prefix=""):Promise<Record<string,unknown>> {
  const out:Record<string,unknown>={};
  for(const file of await readdir(join(root,prefix),{withFileTypes:true}).catch(()=>[])) {
    const path=prefix?`${prefix}/${file.name}`:file.name;
    if(file.isDirectory()) Object.assign(out,await evidence(root,path));
    else if(file.name.endsWith(".json")) out[path]=JSON.parse(await readFile(join(root,path),"utf8"));
  }return out;
}
async function run(input:Input,index:number) {
  const root=join(ROOT,`case-${index}`);await rm(root,{recursive:true,force:true});await mkdir(root,{recursive:true});
  const config={configPath:join(root,"server.json"),port:4721,token:"fixture-local-token",readOnly:input.readOnly,
    workspaces:input.apps.flatMap(app=>app.projects.filter(project=>project.live).map(project=>({id:project.workspaceId,path:join(root,project.workspaceId)})))} as ServerConfig;
  const store=await specialistStore(config);const ids=new Map<string,string>();const taskIds=new Map<string,string[]>();
  let now=input.bootedAt;Date.now=()=>now;
  for(const [index,app] of input.apps.entries()) {
    now=input.bootedAt+index;
    const created=store.create(applicationInput.parse({userName:"Fixture",name:`App ${app.id}`,specialty:"local",template:"custom"}),{agents:0,skills:0});ids.set(app.id,created.id);
    for(const project of app.projects){await mkdir(join(root,project.workspaceId,"proyecto"),{recursive:true});store.bind(project.workspaceId,created.id,join(root,project.workspaceId));}
    const dir=join(specialistDirectory(config),created.id);await mkdir(dir,{recursive:true});
    await writeFile(join(dir,"tasks.json"),app.tasks==="corrupt"?"{broken":JSON.stringify(app.tasks,null,2));
    taskIds.set(app.id,app.tasks==="corrupt"?[]:app.tasks.map(task=>task.id));
    if(app.tasks!=="corrupt")for(const task of app.tasks)if(task.running){
      const running=task.running;const record={at:running.startedAt,mode:running.mode,missed:running.missed,workspaceId:running.workspaceId,sessionId:running.sessionId,status:"dispatched",detail:null};
      await mkdir(join(dir,"tasks"),{recursive:true});await writeFile(join(dir,"tasks",`${task.id}.json`),JSON.stringify([...(app.extraRuns?.[task.id]??[]),record],null,2));
      const project=app.projects.find(project=>project.workspaceId===running.workspaceId)??app.projects[0];
      if(project && running.evidencePath){const path=join(root,project.workspaceId,running.evidencePath);await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(record,null,2));}
    }
  }
  now=input.bootedAt;
  async function snapshot() {
    const apps:Record<string,unknown>={};const files:Record<string,unknown>={};
    for(const app of input.apps){const id=ids.get(app.id);assert.ok(id);const runs:Record<string,unknown>={};
      for(const taskId of taskIds.get(app.id)??[])runs[taskId]=await listRuns(config,id,taskId);
      apps[app.id]={tasks:await listTasks(config,id).catch(()=>({unreadable:true})),runs};
      for(const project of app.projects)for(const [path,data]of Object.entries(await evidence(join(root,project.workspaceId))))files[`${project.workspaceId}/${path}`]=data;
    }return {apps,evidence:files};
  }
  const trace:unknown[]=[];let current=input.steps[0];let changed=false;let scheduler:Awaited<ReturnType<typeof createSpecialistScheduler>>;
  scheduler=await createSpecialistScheduler(config,async request=>{
    const url=new URL(request.url);const match=/^\/workspace\/([^/]+)\/opencode2\/api(.*)$/.exec(url.pathname);assert.ok(match);
    const path=`${match[2]}${url.search}`;const workspaceId=decodeURIComponent(match[1]);
    trace.push({workspaceId,path,method:request.method,body:request.method==="GET"?null:await request.json(),state:await snapshot()});
    assert.equal(request.headers.get("x-openwork-task-recovery"),"off");
    const controls=current.controlsAfter;if(controls && controls.path===path && !changed){changed=true;if(controls.stopped)await scheduler.stop();if(controls.readOnly!==undefined)config.readOnly=controls.readOnly;if(controls.enabled!==undefined)process.env.DEN_FEATURE_SCHEDULED_TASKS=String(controls.enabled);}
    if(current.failures[path]==="transport")throw new Error("local engine unavailable");
    if(current.failures[path]==="http")return new Response("unavailable",{status:503});
    if(request.method==="POST")return path==="/session"?Response.json({data:{id:"ses_new"}}):new Response(null,{status:204});
    const value=path.startsWith("/session?")?current.children:path.endsWith("/permission")?current.permissions[decodeURIComponent(match[2].split("/")[2])]??[]:current.messages;
    return Response.json(current.envelope?{data:value}:value);
  });
  if(input.stopped)await scheduler.stop();
  const steps:unknown[]=[];
  try {for(const item of input.steps){current=item;changed=false;now=item.at;let result:unknown="ok";try{await scheduler.tick();}catch(error){if(!(error instanceof ApiError))throw error;result={apiError:{status:error.status,code:error.code,message:error.message}};}steps.push({result,state:await snapshot()});}return {trace,steps};}
  finally{await scheduler.stop();await rm(root,{recursive:true,force:true});}
}
const sources=["../src/specialists/scheduler.ts","../src/specialists/tasks.ts","../src/specialists/store.ts","specialist-task-observation-contract.test.ts"];
async function hashes(){const out:Record<string,string>={};for(const source of sources)out[source]=createHash("sha256").update(await readFile(new URL(source,import.meta.url))).digest("hex");return out;}
test("observation/tick contracts execute real TS scheduler with transport snapshots",async()=>{
  const keys=["HOME","XDG_CONFIG_HOME","XDG_DATA_HOME","XDG_STATE_HOME","XDG_CACHE_HOME","OPENWORK_ENV_STORE","DEN_FEATURE_SCHEDULED_TASKS","DEN_FEATURE_PROJECTS_EXPERIENCE","DEN_FEATURE_TASK_ISOLATION_REVIEW","TZ"];
  const old=new Map(keys.map(key=>[key,process.env[key]]));const oldNow=Date.now;
  for(const [key,name]of[["HOME","home"],["XDG_CONFIG_HOME","config"],["XDG_DATA_HOME","data"],["XDG_STATE_HOME","state"],["XDG_CACHE_HOME","cache"],["OPENWORK_ENV_STORE","env.json"]])process.env[key]=join(ROOT,name);
  process.env.TZ="UTC";process.env.DEN_FEATURE_TASK_ISOLATION_REVIEW="false";
  try {
    const stored:{schemaVersion:number;source:string;cases:Case[]}=UPDATE?{schemaVersion:1,source:"apps/server/src/specialists/scheduler.ts",cases:[]}:JSON.parse(await readFile(URL_VECTORS,"utf8"));
    if(!UPDATE){vectorSchema.parse(stored);assert.deepEqual(JSON.parse(await readFile(new URL("observation.schema.json",URL_VECTORS),"utf8")),z.toJSONSchema(vectorSchema));
      const provenance=z.object({schemaVersion:z.literal(1),sourcesSha256:z.record(z.string(),z.string()),vectorsSha256:z.string()}).strict().parse(JSON.parse(await readFile(new URL("OBSERVATION-PROVENANCE.json",URL_VECTORS),"utf8")));
      assert.deepEqual(provenance.sourcesSha256,await hashes());assert.equal(provenance.vectorsSha256,createHash("sha256").update(await readFile(URL_VECTORS)).digest("hex"));assert.equal(stored.cases.length,cases.length);}
    for(const [index,entry]of cases.entries()){
      process.env.DEN_FEATURE_SCHEDULED_TASKS=String(entry.input.enabled);process.env.DEN_FEATURE_PROJECTS_EXPERIENCE=String(entry.input.projectsExperience);
      const actual=await run(inputSchema.parse(entry.input),index);expectedSchema.parse(actual);
      if(UPDATE)stored.cases.push({...entry,expected:actual});else{assert.equal(stored.cases[index].name,entry.name);assert.deepEqual(stored.cases[index].input,entry.input);assert.deepEqual(actual,stored.cases[index].expected,entry.name);}
    }
    if(UPDATE){vectorSchema.parse(stored);await writeFile(URL_VECTORS,`${JSON.stringify(stored,null,2)}\n`);await writeFile(new URL("observation.schema.json",URL_VECTORS),`${JSON.stringify(z.toJSONSchema(vectorSchema),null,2)}\n`);await writeFile(new URL("OBSERVATION-PROVENANCE.json",URL_VECTORS),`${JSON.stringify({schemaVersion:1,sourcesSha256:await hashes(),vectorsSha256:createHash("sha256").update(await readFile(URL_VECTORS)).digest("hex")},null,2)}\n`);}
  }finally{Date.now=oldNow;for(const[key,value]of old){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});

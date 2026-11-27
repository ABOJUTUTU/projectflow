import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let ts;
try { ts = require("typescript"); } catch { ts = require("../../gazi-mail/node_modules/typescript"); }
const root = resolve(import.meta.dirname,"..");
const cache = new Map();
const dataModule=source=>`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
globalThis.__flowIdentity=null;
globalThis.__flowEnv={};
async function moduleSource(path){
  const file=resolve(root,path); if(cache.has(file))return cache.get(file);
  let source=ts.transpileModule(await readFile(file,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  for(const [,specifier]of [...source.matchAll(/from ["']([^"']+)["']/g)]){
    let replacement;
    if(specifier==="cloudflare:workers")replacement=dataModule("export const env=globalThis.__flowEnv;");
    else if(specifier.endsWith("app/chatgpt-auth"))replacement=dataModule("export async function getChatGPTUser(){return globalThis.__flowIdentity;}");
    else if(specifier.startsWith("."))replacement=await moduleSource(resolve(dirname(file),`${specifier}.ts`));
    if(replacement)source=source.replaceAll(`from "${specifier}"`,`from "${replacement}"`).replaceAll(`from '${specifier}'`,`from '${replacement}'`);
  }
  const url=dataModule(source);cache.set(file,url);return url;
}
const flow=await import(await moduleSource("lib/flow.ts"));
class TestD1{
  constructor(sql){this.sql=new DatabaseSync(":memory:");this.sql.exec("PRAGMA foreign_keys=ON;");this.sql.exec(sql);}
  prepare(sql){
    const statement=this.sql.prepare(sql);let values=[];
    const query={bind(...bound){values=bound;return query;},async first(){return statement.get(...values)??null;},async all(){return {results:statement.all(...values),success:true};},_run(){const result=statement.run(...values);return {meta:{changes:Number(result.changes)},success:true};},async run(){return query._run();}};return query;
  }
  async batch(statements){this.sql.exec("BEGIN");try{const result=statements.map(s=>s._run());this.sql.exec("COMMIT");return result;}catch(error){this.sql.exec("ROLLBACK");throw error;}}
}
let schema;
async function database(){if(!schema){const files=(await readdir(resolve(root,"drizzle"))).filter(f=>f.endsWith(".sql")).sort();assert.ok(files.length,"Generate the production migration first.");schema=(await Promise.all(files.map(f=>readFile(resolve(root,"drizzle",f),"utf8")))).join("\n");}return new TestD1(schema);}
async function user(db,id,email=`${id}@example.com`){const person={id,email,name:id,onboarded:true};await db.prepare("INSERT INTO flow_users (id,email,name,onboarded,created_at) VALUES (?,?,?,1,?)").bind(id,email,id,new Date().toISOString()).run();return {db,user:person};}
async function fixture(){const db=await database(),owner=await user(db,"owner"),outsider=await user(db,"outsider"),viewer=await user(db,"viewer"),editor=await user(db,"editor");const {workspaceId}=await flow.mutate(owner,{action:"create_workspace",name:"Private team"});const {projectId}=await flow.mutate(owner,{action:"create_project",workspaceId,name:"Real project",description:"",color:"#7865e9"});await db.prepare("INSERT INTO flow_members (id,workspace_id,user_id,role,created_at) VALUES ('viewer-member',?,'viewer','viewer',?),('editor-member',?,'editor','member',?)").bind(workspaceId,new Date().toISOString(),workspaceId,new Date().toISOString()).run();return {db,owner,outsider,viewer,editor,workspaceId,projectId};}
const denied=status=>error=>error instanceof flow.FlowError&&error.status===status;
const makeTask=(f,extra={})=>flow.mutate(f.owner,{action:"create_task",workspaceId:f.workspaceId,projectId:f.projectId,title:"Ship the release",...extra});
test("anonymous requests cannot forge Sites identity headers",async()=>{globalThis.__flowIdentity=null;await assert.rejects(flow.flowContext(new Request("https://projectflow.test/api/flow",{headers:{"oai-authenticated-user-id":"owner","oai-authenticated-user-email":"owner@example.com"}})),denied(401));});
test("mutations reject cross-site and missing-origin requests",()=>{assert.throws(()=>flow.assertOrigin(new Request("https://projectflow.test/api/flow",{method:"POST",headers:{origin:"https://evil.test","content-type":"application/json"},body:"{}"})),denied(403));assert.throws(()=>flow.assertOrigin(new Request("https://projectflow.test/api/flow",{method:"POST",headers:{"content-type":"application/json"},body:"{}"})),denied(403));});
test("nonmembers cannot read, create, import or access another workspace task",async()=>{const f=await fixture();const {taskId}=await makeTask(f);await assert.rejects(flow.getState(f.outsider,f.workspaceId),denied(403));for(const payload of [{action:"create_project",name:"attack"},{action:"import_tasks",requestId:"attack",rows:[{title:"attack"}],projectId:f.projectId}])await assert.rejects(flow.mutate(f.outsider,{workspaceId:f.workspaceId,...payload}),denied(403));await assert.rejects(flow.mutate(f.outsider,{action:"comment",taskId,body:"attack"}),denied(403));});
test("viewer can read but cannot write or invite",async()=>{const f=await fixture();const state=await flow.getState(f.viewer,f.workspaceId);assert.equal(state.workspace.role,"viewer");await assert.rejects(flow.mutate(f.viewer,{action:"create_task",workspaceId:f.workspaceId,projectId:f.projectId,title:"attack"}),denied(403));await assert.rejects(flow.mutate(f.viewer,{action:"invite",workspaceId:f.workspaceId,email:"new@example.com",role:"member"}),denied(403));});
test("cross-workspace projects, assignees and dependencies are rejected",async()=>{const f=await fixture();const second=await flow.mutate(f.outsider,{action:"create_workspace",name:"Other"});const p=await flow.mutate(f.outsider,{action:"create_project",workspaceId:second.workspaceId,name:"Other project"});const t=await flow.mutate(f.outsider,{action:"create_task",workspaceId:second.workspaceId,projectId:p.projectId,title:"Other task"});for(const extra of [{projectId:p.projectId},{assigneeId:"outsider"},{dependencyId:t.taskId}])await assert.rejects(makeTask(f,extra),denied(400));});
test("real dates and date ordering are enforced",async()=>{const f=await fixture();for(const extra of [{startDate:"2026-02-30"},{dueDate:"tomorrow"},{startDate:"2026-11-12",dueDate:"2026-11-11"}])await assert.rejects(makeTask(f,extra),denied(400));});
test("task changes persist and stale edits cannot overwrite newer changes",async()=>{const f=await fixture();const {taskId}=await makeTask(f);await flow.mutate(f.editor,{action:"update_task",taskId,version:1,status:"in_progress"});await assert.rejects(flow.mutate(f.owner,{action:"update_task",taskId,version:1,title:"stale edit"}),denied(409));const state=await flow.getState(f.owner,f.workspaceId);assert.equal(state.tasks[0].status,"in_progress");assert.equal(state.tasks[0].version,2);assert.equal(state.tasks[0].title,"Ship the release");});
test("concurrent edits have one winner and no phantom activity",async()=>{const f=await fixture();const {taskId}=await makeTask(f);const results=await Promise.allSettled([flow.mutate(f.owner,{action:"update_task",taskId,version:1,title:"first"}),flow.mutate(f.editor,{action:"update_task",taskId,version:1,title:"second"})]);assert.equal(results.filter(r=>r.status==="fulfilled").length,1);const state=await flow.getState(f.owner,f.workspaceId);assert.equal(state.tasks[0].version,2);assert.equal(state.activity.filter(a=>a.body.startsWith("updated")).length,1);});
test("dependencies reject self links and multi-task cycles",async()=>{const f=await fixture();const a=await makeTask(f,{title:"A"}),b=await makeTask(f,{title:"B",dependencyId:a.taskId});await assert.rejects(flow.mutate(f.owner,{action:"update_task",taskId:a.taskId,version:1,dependencyId:a.taskId}),denied(400));await assert.rejects(flow.mutate(f.owner,{action:"update_task",taskId:a.taskId,version:1,dependencyId:b.taskId}),denied(400));});
test("invitations are hashed, email-bound, expiring and single-use",async()=>{const f=await fixture();const invite=await flow.mutate(f.owner,{action:"invite",workspaceId:f.workspaceId,email:"outsider@example.com",role:"member"});const row=f.db.sql.prepare("SELECT token_hash FROM flow_invites WHERE id=?").get(invite.id);assert.notEqual(row.token_hash,invite.token);assert.equal(row.token_hash.length,64);const state=await flow.getState(f.owner,f.workspaceId);assert.equal("token"in state.invites[0],false);await assert.rejects(flow.mutate(f.viewer,{action:"join",token:invite.token}),denied(403));await flow.mutate(f.outsider,{action:"join",token:invite.token});await assert.rejects(flow.mutate(f.outsider,{action:"join",token:invite.token}),denied(400));assert.equal((await flow.getState(f.outsider,f.workspaceId)).workspace.role,"member");});
test("expired and revoked invitations cannot join",async()=>{const f=await fixture();const invite=await flow.mutate(f.owner,{action:"invite",workspaceId:f.workspaceId,email:"outsider@example.com"});f.db.sql.prepare("UPDATE flow_invites SET expires_at='2020-01-01' WHERE id=?").run(invite.id);await assert.rejects(flow.mutate(f.outsider,{action:"join",token:invite.token}),denied(400));const second=await flow.mutate(f.owner,{action:"invite",workspaceId:f.workspaceId,email:"outsider@example.com"});await flow.mutate(f.owner,{action:"revoke_invite",workspaceId:f.workspaceId,inviteId:second.id});await assert.rejects(flow.mutate(f.outsider,{action:"join",token:second.token}),denied(400));});
test("role management preserves the last owner and prevents admin escalation",async()=>{const f=await fixture();const state=await flow.getState(f.owner,f.workspaceId);const ownerMember=state.members.find(m=>m.userId==="owner");await assert.rejects(flow.mutate(f.owner,{action:"set_role",workspaceId:f.workspaceId,memberId:ownerMember.id,role:"member"}),denied(409));await flow.mutate(f.owner,{action:"set_role",workspaceId:f.workspaceId,memberId:"editor-member",role:"admin"});await assert.rejects(flow.mutate(f.editor,{action:"set_role",workspaceId:f.workspaceId,memberId:"editor-member",role:"owner"}),denied(403));});
test("comments notify relevant people without notifying the actor",async()=>{const f=await fixture();const {taskId}=await makeTask(f,{assigneeId:"editor"});await flow.mutate(f.editor,{action:"comment",taskId,body:"Ready for review"});const owner=await flow.getState(f.owner,f.workspaceId),editor=await flow.getState(f.editor,f.workspaceId);assert.equal(owner.comments[0].body,"Ready for review");assert.equal(owner.notifications.length,1);assert.match(owner.notifications[0].body,/commented/);assert.equal(editor.notifications.length,1);assert.match(editor.notifications[0].body,/assigned/);await flow.mutate(f.owner,{action:"mark_read",workspaceId:f.workspaceId});assert.equal((await flow.getState(f.owner,f.workspaceId)).notifications[0].read,true);assert.equal((await flow.getState(f.editor,f.workspaceId)).notifications[0].read,false);});
test("import validates all rows before writing and deduplicates batches and external IDs",async()=>{const f=await fixture();await assert.rejects(flow.mutate(f.owner,{action:"import_tasks",workspaceId:f.workspaceId,projectId:f.projectId,requestId:"invalid",rows:[{title:"valid"},{title:""}]}),denied(400));assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks.length,0);const payload={action:"import_tasks",workspaceId:f.workspaceId,projectId:f.projectId,source:"linear",requestId:"batch-a",rows:[{title:"Imported",externalId:"LIN-1"}]};assert.equal((await flow.mutate(f.owner,payload)).created,1);assert.equal((await flow.mutate(f.owner,payload)).created,0);assert.equal((await flow.mutate(f.owner,{...payload,requestId:"batch-b"})).skipped,1);assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks.length,1);});
test("delete checks version and clears comments and dependent links",async()=>{const f=await fixture();const a=await makeTask(f,{title:"A"}),b=await makeTask(f,{title:"B",dependencyId:a.taskId});await flow.mutate(f.editor,{action:"comment",taskId:a.taskId,body:"note"});await assert.rejects(flow.mutate(f.owner,{action:"delete_task",taskId:a.taskId,version:99}),denied(409));await flow.mutate(f.owner,{action:"delete_task",taskId:a.taskId,version:1});const state=await flow.getState(f.owner,f.workspaceId);assert.equal(state.tasks.length,1);assert.equal(state.tasks[0].id,b.taskId);assert.equal(state.tasks[0].dependencyId,null);assert.equal(state.comments.length,0);assert.ok(state.activity.some(a=>a.body.startsWith("deleted")));});
test("sample data is explicit, reusable and contains no fabricated people",async()=>{const f=await fixture();assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks.length,0);const result=await flow.mutate(f.owner,{action:"sample_data",workspaceId:f.workspaceId});const state=await flow.getState(f.owner,f.workspaceId);assert.equal(state.tasks.length,7);assert.ok(state.tasks.every(t=>t.description.startsWith("Sample task:")&&t.assigneeId==="owner"));assert.equal((await flow.mutate(f.owner,{action:"sample_data",workspaceId:f.workspaceId})).projectId,result.projectId);assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks.length,7);});

test("permission changes between validation and commit block every workspace write without phantom records",async()=>{
  for(const action of ["create_project","create_task","comment","delete_task","update_task","duplicate_task","invite","revoke_invite","set_role","import_tasks","sample_data"]){
    const f=await fixture(),{taskId}=await makeTask(f,{assigneeId:"editor"});
    const invite=action==="revoke_invite"?await flow.mutate(f.owner,{action:"invite",workspaceId:f.workspaceId,email:"outsider@example.com"}):null;
    const tables=["flow_projects","flow_tasks","flow_comments","flow_notifications","flow_activity","flow_invites","flow_imports"];
    const counts=()=>tables.map(table=>f.db.sql.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
    const before=counts(),beforeRole=f.db.sql.prepare("SELECT role FROM flow_members WHERE id='viewer-member'").get().role;
    const batch=f.db.batch.bind(f.db);
    f.db.batch=async statements=>{f.db.sql.prepare("UPDATE flow_members SET role='viewer' WHERE workspace_id=? AND user_id='owner'").run(f.workspaceId);f.db.batch=batch;return batch(statements);};
    const payload={action,workspaceId:f.workspaceId,projectId:f.projectId,taskId,version:1,name:"Permission race",title:"Permission race",body:"Permission race",email:"outsider@example.com",role:"member",memberId:"viewer-member",inviteId:invite?.id,requestId:"permission-race",rows:[{title:"Permission race"}]};
    await assert.rejects(flow.mutate(f.owner,payload),denied(409),`${action} must recheck permission at commit`);
    assert.deepEqual(counts(),before,`${action} must not leave phantom records`);
    assert.equal(f.db.sql.prepare("SELECT role FROM flow_members WHERE id='viewer-member'").get().role,beforeRole);
  }
});

test("opposing concurrent dependency edits cannot create a cycle",async()=>{
  const f=await fixture(),a=await makeTask(f,{title:"A"}),b=await makeTask(f,{title:"B"});
  const edits=await Promise.allSettled([flow.mutate(f.owner,{action:"update_task",taskId:a.taskId,version:1,dependencyId:b.taskId}),flow.mutate(f.editor,{action:"update_task",taskId:b.taskId,version:1,dependencyId:a.taskId})]);
  assert.equal(edits.filter(r=>r.status==="fulfilled").length,1);
  const state=await flow.getState(f.owner,f.workspaceId);
  assert.equal(state.tasks.filter(t=>t.dependencyId!==null).length,1);
  assert.equal(state.activity.filter(a=>a.body.startsWith("updated")).length,1);
});

test("deleting a dependency during an edit cannot leave a dangling link",async()=>{
  const f=await fixture(),a=await makeTask(f,{title:"A"}),b=await makeTask(f,{title:"B"});
  const batch=f.db.batch.bind(f.db);f.db.batch=async statements=>{f.db.sql.prepare("DELETE FROM flow_tasks WHERE id=?").run(b.taskId);f.db.batch=batch;return batch(statements);};
  await assert.rejects(flow.mutate(f.owner,{action:"update_task",taskId:a.taskId,version:1,dependencyId:b.taskId}),denied(409));
  const state=await flow.getState(f.owner,f.workspaceId);assert.equal(state.tasks[0].dependencyId,null);assert.equal(state.tasks[0].version,1);
});

test("concurrent import retries create one batch with one set of tasks",async()=>{
  const f=await fixture(),payload={action:"import_tasks",workspaceId:f.workspaceId,projectId:f.projectId,source:"linear",requestId:"same-batch",rows:[{title:"A",externalId:"LIN-A"},{title:"B",externalId:"LIN-B"}]};
  const results=await Promise.all([flow.mutate(f.owner,payload),flow.mutate(f.editor,payload)]);
  assert.equal(results.reduce((n,r)=>n+r.created,0),2);const state=await flow.getState(f.owner,f.workspaceId);assert.equal(state.tasks.length,2);assert.equal(state.activity.filter(a=>a.body.startsWith("imported")).length,1);
});

test("concurrent owner demotions preserve one owner",async()=>{
  const f=await fixture();f.db.sql.prepare("UPDATE flow_members SET role='owner' WHERE id='editor-member'").run();
  const ownerId=(await flow.getState(f.owner,f.workspaceId)).members.find(m=>m.userId==="owner").id;
  const results=await Promise.allSettled([flow.mutate(f.owner,{action:"set_role",workspaceId:f.workspaceId,memberId:ownerId,role:"member"}),flow.mutate(f.editor,{action:"set_role",workspaceId:f.workspaceId,memberId:"editor-member",role:"member"})]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM flow_members WHERE workspace_id=? AND role='owner'").get(f.workspaceId).n,1);
});

test("checklist migration preserves existing task content and defaults to an empty list",async()=>{
  const files=(await readdir(resolve(root,"drizzle"))).filter(f=>f.endsWith(".sql")).sort();
  assert.ok(files.length>=2,"Generate the checklist migration.");
  const db=new TestD1(await readFile(resolve(root,"drizzle",files[0]),"utf8"));
  const owner=await user(db,"owner");
  db.sql.exec("INSERT INTO flow_workspaces (id,name,slug,created_by,created_at) VALUES ('legacy-workspace','Existing team','existing','owner','2026-11-11'); INSERT INTO flow_members (id,workspace_id,user_id,role,created_at) VALUES ('legacy-owner','legacy-workspace','owner','owner','2026-11-11'); INSERT INTO flow_projects (id,workspace_id,name,description,color,created_at) VALUES ('legacy-project','legacy-workspace','Existing project','','#7865e9','2026-11-11'); INSERT INTO flow_tasks (id,workspace_id,project_id,title,description,status,priority,created_by,created_at,updated_at,mutation_id) VALUES ('legacy-task','legacy-workspace','legacy-project','Existing task','Existing description','in_progress','high','owner','2026-11-11','2026-11-11','legacy-mutation');");
  for(const file of files.slice(1))db.sql.exec(await readFile(resolve(root,"drizzle",file),"utf8"));
  const task=(await flow.getState(owner,"legacy-workspace")).tasks[0];
  assert.equal(task.title,"Existing task");assert.equal(task.description,"Existing description");assert.equal(task.status,"in_progress");assert.equal(task.version,1);assert.deepEqual(task.checklist,[]);
});

test("task checklists persist with version protection and omitted checklist edits preserve items",async()=>{
  const f=await fixture(),checklist=[{id:"brief",text:"Agree the release brief",done:false}];
  const {taskId}=await makeTask(f,{checklist});
  assert.deepEqual((await flow.getState(f.owner,f.workspaceId)).tasks[0].checklist,checklist);
  const completed=[{...checklist[0],done:true}];
  await flow.mutate(f.editor,{action:"update_task",taskId,version:1,checklist:completed});
  await flow.mutate(f.owner,{action:"update_task",taskId,version:2,description:"Checklist kept"});
  await assert.rejects(flow.mutate(f.editor,{action:"update_task",taskId,version:2,checklist}),denied(409));
  const saved=(await flow.getState(f.owner,f.workspaceId)).tasks[0];assert.deepEqual(saved.checklist,completed);assert.equal(saved.version,3);
  await assert.rejects(flow.mutate(f.viewer,{action:"update_task",taskId,version:3,checklist:[]}),denied(403));
});

test("checklist validation rejects malformed, duplicate and excessive items before writing",async()=>{
  const f=await fixture();
  for(const checklist of [null,{},"text",Array.from({length:31},(_,i)=>({id:String(i),text:"Task",done:false})),[{id:"same",text:"A",done:false},{id:" same ",text:"B",done:true}],[{id:"",text:"A",done:false}],[{id:"id",text:" ",done:false}],[{id:"id",text:"A"}],[{id:"id",text:"A",done:"false"}],[{id:"id",text:"A".repeat(301),done:false}]]){
    await assert.rejects(makeTask(f,{checklist}),denied(400));
  }
  assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks.length,0);
  const result=await flow.mutate(f.owner,{action:"import_tasks",workspaceId:f.workspaceId,projectId:f.projectId,requestId:"checklist-import",rows:[{title:"Imported plan",checklist:[{id:"a",text:"Imported step",done:false}]}]});
  assert.equal(result.created,1);assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks[0].checklist[0].text,"Imported step");
});

test("duplicate task copies content into an independent fresh task without comments or dependency",async()=>{
  const f=await fixture(),dependency=await makeTask(f,{title:"Dependency"});
  const source=await makeTask(f,{title:"A".repeat(240),description:"Detailed plan",status:"done",priority:"urgent",assigneeId:"editor",startDate:"2026-11-12",dueDate:"2026-11-18",labels:["release"],dependencyId:dependency.taskId,checklist:[{id:"original-step",text:"Review",done:true}]});
  await flow.mutate(f.owner,{action:"comment",taskId:source.taskId,body:"Original conversation"});
  await assert.rejects(flow.mutate(f.viewer,{action:"duplicate_task",taskId:source.taskId,version:1}),denied(403));
  await assert.rejects(flow.mutate(f.outsider,{action:"duplicate_task",taskId:source.taskId,version:1}),denied(403));
  await assert.rejects(flow.mutate(f.editor,{action:"duplicate_task",taskId:source.taskId,version:0}),denied(409));
  const result=await flow.mutate(f.editor,{action:"duplicate_task",taskId:source.taskId,version:1});
  const state=await flow.getState(f.owner,f.workspaceId),copy=state.tasks.find(t=>t.id===result.taskId),original=state.tasks.find(t=>t.id===source.taskId);
  assert.notEqual(copy.id,source.taskId);assert.equal(copy.title.length,240);assert.ok(copy.title.endsWith(" (copy)"));assert.equal(copy.description,"Detailed plan");assert.equal(copy.status,"todo");assert.equal(copy.priority,"urgent");assert.equal(copy.projectId,f.projectId);assert.equal(copy.assigneeId,"editor");assert.equal(copy.startDate,"2026-11-12");assert.equal(copy.dueDate,"2026-11-18");assert.deepEqual(copy.labels,["release"]);assert.equal(copy.dependencyId,null);assert.equal(copy.version,1);assert.equal(copy.createdBy,"editor");
  assert.deepEqual(copy.checklist.map(({text,done})=>({text,done})),[{text:"Review",done:false}]);assert.notEqual(copy.checklist[0].id,original.checklist[0].id);assert.equal(original.checklist[0].done,true);assert.equal(original.version,1);assert.equal(state.comments.filter(c=>c.taskId===copy.id).length,0);
  await flow.mutate(f.editor,{action:"update_task",taskId:copy.id,version:1,checklist:[]});assert.equal((await flow.getState(f.owner,f.workspaceId)).tasks.find(t=>t.id===source.taskId).checklist.length,1);
});

test("duplicate refuses a source changed or deleted between validation and commit without phantom writes",async()=>{
  for(const change of ["update","delete"]){
    const f=await fixture(),source=await makeTask(f),before=await flow.getState(f.owner,f.workspaceId),batch=f.db.batch.bind(f.db);
    f.db.batch=async statements=>{if(change==="update")f.db.sql.prepare("UPDATE flow_tasks SET title='Concurrent edit',version=version+1 WHERE id=?").run(source.taskId);else f.db.sql.prepare("DELETE FROM flow_tasks WHERE id=?").run(source.taskId);f.db.batch=batch;return batch(statements);};
    await assert.rejects(flow.mutate(f.owner,{action:"duplicate_task",taskId:source.taskId,version:1}),denied(409));
    const after=await flow.getState(f.owner,f.workspaceId);assert.equal(after.tasks.length,change==="update"?1:0);assert.equal(after.activity.length,before.activity.length);assert.equal(after.notifications.length,before.notifications.length);assert.equal(after.revision,before.revision);
  }
});

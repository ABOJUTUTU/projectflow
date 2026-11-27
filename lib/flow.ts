import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../app/chatgpt-auth";
import { STATUSES, PRIORITIES, ROLES } from "./flow-types";
import type { FlowState, FlowUser, FlowWorkspace, FlowTask, WorkspaceRole, TaskStatus, TaskPriority } from "./flow-types";

export class FlowError extends Error { constructor(public status: number, message: string) { super(message); } }
export type FlowContext = { db: D1Database; user: FlowUser };
type TaskRow = Omit<FlowTask, "labels" | "checklist"> & { workspaceId: string; labels: string; checklist: string };
type MemberRow = { id: string; userId: string; role: WorkspaceRole };
const stamp = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const TASK_COLUMNS = "id, workspace_id AS workspaceId, project_id AS projectId, title, description, status, priority, assignee_id AS assigneeId, start_date AS startDate, due_date AS dueDate, labels, checklist, dependency_id AS dependencyId, version, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt";
export function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) throw new FlowError(400, "A JSON object is required."); return value as Record<string, unknown>; }
export function string(value: unknown, name: string, limit = 160, required = true): string {
  if (typeof value !== "string" || value.length > limit || (required && !value.trim())) throw new FlowError(400, `${name} must be ${required ? "nonempty text" : "text"} of at most ${limit} characters.`);
  return value.trim();
}
function choice<T extends string>(value: unknown, choices: readonly T[], name: string): T { if (typeof value !== "string" || !choices.includes(value as T)) throw new FlowError(400, `Choose a valid ${name}.`); return value as T; }
function calendar(value: unknown, name: string): string | null {
  if (value === null || value === "" || value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new FlowError(400, `${name} must be a real date in YYYY-MM-DD format.`);
  return value;
}
async function digest(value: string) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map(v => v.toString(16).padStart(2, "0")).join(""); }
export function assertOrigin(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") throw new FlowError(403, "Use this workspace to make changes.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new FlowError(415, "Use application/json.");
}
export async function flowContext(request: Request, mutation = false): Promise<FlowContext> {
  const identity = await getChatGPTUser();
  if (!identity) throw new FlowError(401, "Sign in to ProjectFlow to continue.");
  if (mutation) assertOrigin(request);
  if (!env.DB) throw new FlowError(503, "ProjectFlow storage is not configured.");
  const email = identity.email.trim().toLowerCase();
  await env.DB.prepare("INSERT INTO flow_users (id,email,name,onboarded,created_at) VALUES (?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email").bind(identity.userId, email, identity.fullName || identity.displayName || email.split("@")[0], stamp()).run();
  const row = await env.DB.prepare("SELECT id,email,name,onboarded FROM flow_users WHERE id=?").bind(identity.userId).first<{ id: string; name: string; email: string; onboarded: number }>();
  if (!row) throw new FlowError(503, "Your profile could not be loaded.");
  return { db: env.DB, user: { ...row, onboarded: row.onboarded === 1 } };
}
export async function member(ctx: FlowContext, workspaceId: string, write = false, admin = false): Promise<MemberRow> {
  const row = await ctx.db.prepare("SELECT id,user_id AS userId,role FROM flow_members WHERE workspace_id=? AND user_id=?").bind(workspaceId, ctx.user.id).first<MemberRow>();
  if (!row) throw new FlowError(403, "You do not have access to this workspace.");
  if (write && row.role === "viewer") throw new FlowError(403, "Viewers can read this workspace, but cannot change it.");
  if (admin && !["owner", "admin"].includes(row.role)) throw new FlowError(403, "Only workspace owners and admins can manage the team.");
  return row;
}
async function task(ctx: FlowContext, taskId: string, write = false): Promise<TaskRow> {
  const row = await ctx.db.prepare(`SELECT ${TASK_COLUMNS} FROM flow_tasks WHERE id=?`).bind(taskId).first<TaskRow>();
  if (!row) throw new FlowError(404, "Task not found.");
  await member(ctx, row.workspaceId, write);
  return row;
}
function publicTask(row: TaskRow): FlowTask {
  const { workspaceId: _workspaceId, ...rest } = row;
  return { ...rest, labels: JSON.parse(row.labels) as string[], checklist: JSON.parse(row.checklist || "[]") as FlowTask["checklist"] };
}
const WRITE_ACCESS = "EXISTS (SELECT 1 FROM flow_members WHERE workspace_id=? AND user_id=? AND role!='viewer')";
const ADMIN_ACCESS = "EXISTS (SELECT 1 FROM flow_members WHERE workspace_id=? AND user_id=? AND role IN ('owner','admin'))";
function revision(ctx: FlowContext, workspaceId: string, gate?: string, values: unknown[] = []) { return ctx.db.prepare("UPDATE flow_workspaces SET revision=revision+1 WHERE id=?"+(gate?` AND ${gate}`:"" )).bind(workspaceId,...values); }
function log(ctx: FlowContext, workspaceId: string, body: string, taskId: string | null = null, id = uuid(), at = stamp()) {
  return ctx.db.prepare("INSERT INTO flow_activity (id,workspace_id,task_id,user_id,body,created_at) VALUES (?,?,?,?,?,?)").bind(id, workspaceId, taskId, ctx.user.id, body, at);
}
function logIf(ctx: FlowContext, workspaceId: string, body: string, gate: string, values: unknown[], taskId: string | null = null, at = stamp()) {
  return ctx.db.prepare(`INSERT INTO flow_activity (id,workspace_id,task_id,user_id,body,created_at) SELECT ?,?,?,?,?,? WHERE ${gate}`).bind(uuid(),workspaceId,taskId,ctx.user.id,body,at,...values);
}
function notify(ctx: FlowContext, workspaceId: string, userId: string, body: string, taskId: string | null = null, at = stamp(), gate?: string, values: unknown[] = []) {
  return ctx.db.prepare("INSERT INTO flow_notifications (id,workspace_id,user_id,task_id,body,read,created_at) SELECT ?,?,?,?,?,0,? WHERE ? != ? AND EXISTS (SELECT 1 FROM flow_members WHERE workspace_id=? AND user_id=?)"+(gate?` AND ${gate}`:"")).bind(uuid(), workspaceId, userId, taskId, body, at, userId, ctx.user.id, workspaceId, userId,...values);
}
export async function getState(ctx: FlowContext, requested?: string | null): Promise<FlowState> {
  const all = await ctx.db.prepare("SELECT w.id,w.name,w.slug,m.role FROM flow_workspaces w JOIN flow_members m ON w.id=m.workspace_id WHERE m.user_id=? ORDER BY w.created_at ASC").bind(ctx.user.id).all<FlowWorkspace>();
  const selected = requested ? all.results.find(w => w.id === requested) : all.results[0];
  if (requested && !selected) throw new FlowError(403, "You do not have access to this workspace.");
  const state: FlowState = { user: ctx.user, workspaces: all.results, workspace: selected ?? null, members: [], projects: [], tasks: [], comments: [], activity: [], notifications: [], invites: [], revision: 0 };
  if (!selected) return state;
  const workspaceId = selected.id;
  const [people, projects, tasks, comments, activity, notifications, invites, rev] = await Promise.all([
    ctx.db.prepare("SELECT m.id,m.user_id AS userId,u.name,u.email,m.role FROM flow_members m JOIN flow_users u ON u.id=m.user_id WHERE m.workspace_id=? ORDER BY m.created_at").bind(workspaceId).all<FlowState["members"][number]>(),
    ctx.db.prepare("SELECT id,name,color,description FROM flow_projects WHERE workspace_id=? ORDER BY created_at").bind(workspaceId).all<FlowState["projects"][number]>(),
    ctx.db.prepare(`SELECT ${TASK_COLUMNS} FROM flow_tasks WHERE workspace_id=? ORDER BY created_at`).bind(workspaceId).all<TaskRow>(),
    ctx.db.prepare("SELECT c.id,c.task_id AS taskId,c.user_id AS userId,c.body,c.created_at AS createdAt,u.name FROM flow_comments c JOIN flow_users u ON u.id=c.user_id WHERE c.workspace_id=? ORDER BY c.created_at DESC LIMIT 1000").bind(workspaceId).all<FlowState["comments"][number]>(),
    ctx.db.prepare("SELECT a.id,a.task_id AS taskId,a.user_id AS userId,a.body,a.created_at AS createdAt,u.name FROM flow_activity a JOIN flow_users u ON u.id=a.user_id WHERE a.workspace_id=? ORDER BY a.created_at DESC LIMIT 100").bind(workspaceId).all<FlowState["activity"][number]>(),
    ctx.db.prepare("SELECT id,task_id AS taskId,body,read,created_at AS createdAt FROM flow_notifications WHERE workspace_id=? AND user_id=? ORDER BY created_at DESC LIMIT 200").bind(workspaceId, ctx.user.id).all<{id:string;taskId:string|null;body:string;read:number;createdAt:string}>(),
    ["owner", "admin"].includes(selected.role) ? ctx.db.prepare("SELECT id,email,role,expires_at AS expiresAt FROM flow_invites WHERE workspace_id=? AND used_by IS NULL AND expires_at>? ORDER BY created_at DESC").bind(workspaceId, stamp()).all<FlowState["invites"][number]>() : Promise.resolve({ results: [] }),
    ctx.db.prepare("SELECT revision FROM flow_workspaces WHERE id=?").bind(workspaceId).first<{revision:number}>(),
  ]);
  return { ...state, members: people.results, projects: projects.results, tasks: tasks.results.map(publicTask), comments: comments.results.reverse(), activity: activity.results, notifications: notifications.results.map(n => ({ ...n, read: n.read === 1 })), invites: invites.results, revision: rev?.revision ?? 0 };
}
type ValidTask = Pick<FlowTask,"title"|"description"|"status"|"priority"|"assigneeId"|"startDate"|"dueDate"|"labels"|"checklist"|"dependencyId"|"projectId">;
export async function validateTask(ctx: FlowContext, workspaceId: string, data: Record<string, unknown>, prior?: FlowTask): Promise<ValidTask> {
  const value = (key: keyof ValidTask, fallback: unknown) => data[key] === undefined ? prior?.[key] ?? fallback : data[key];
  const projectId = string(value("projectId", ""), "Project id", 100);
  const project = await ctx.db.prepare("SELECT id FROM flow_projects WHERE id=? AND workspace_id=?").bind(projectId, workspaceId).first();
  if (!project) throw new FlowError(400, "Choose a project in this workspace.");
  const rawLabels = value("labels", []);
  if (!Array.isArray(rawLabels) || rawLabels.length > 12) throw new FlowError(400, "Use at most 12 labels.");
  const labels = [...new Set(rawLabels.map(label => string(label, "Label", 40)))];
  const rawChecklist = value("checklist", []);
  if (!Array.isArray(rawChecklist) || rawChecklist.length > 30) throw new FlowError(400, "Use at most 30 checklist items.");
  const checklist = rawChecklist.map(rawItem => {
    const item = object(rawItem);
    const id = string(item.id, "Checklist item id", 100), text = string(item.text, "Checklist item text", 300);
    if (typeof item.done !== "boolean") throw new FlowError(400, "Checklist completion must be true or false.");
    return { id, text, done: item.done };
  });
  if (new Set(checklist.map(item => item.id)).size !== checklist.length) throw new FlowError(400, "Checklist item ids must be unique within a task.");
  const rawAssignee = value("assigneeId", null); const assigneeId = rawAssignee === null || rawAssignee === "" ? null : string(rawAssignee, "Assignee", 150);
  if (assigneeId && !await ctx.db.prepare("SELECT id FROM flow_members WHERE workspace_id=? AND user_id=?").bind(workspaceId, assigneeId).first()) throw new FlowError(400, "Assignee must belong to this workspace.");
  const rawDependency = value("dependencyId", null); const dependencyId = rawDependency === null || rawDependency === "" ? null : string(rawDependency, "Dependency", 100);
  if (dependencyId) {
    if (dependencyId === prior?.id) throw new FlowError(400, "A task cannot depend on itself.");
    if (!await ctx.db.prepare("SELECT id FROM flow_tasks WHERE id=? AND workspace_id=?").bind(dependencyId, workspaceId).first()) throw new FlowError(400, "Dependency must belong to this workspace.");
    if (prior) {
      const cycle = await ctx.db.prepare("WITH RECURSIVE chain(id,dependency_id) AS (SELECT id,dependency_id FROM flow_tasks WHERE id=? AND workspace_id=? UNION SELECT t.id,t.dependency_id FROM flow_tasks t JOIN chain c ON t.id=c.dependency_id WHERE t.workspace_id=?) SELECT id FROM chain WHERE id=? LIMIT 1").bind(dependencyId, workspaceId, workspaceId, prior.id).first();
      if (cycle) throw new FlowError(400, "This dependency would create a cycle.");
    }
  }
  const startDate = calendar(value("startDate", null), "Start date"), dueDate = calendar(value("dueDate", null), "Due date");
  if (startDate && dueDate && startDate > dueDate) throw new FlowError(400, "Due date cannot be before start date.");
  return { projectId, title: string(value("title", ""), "Task title", 240), description: string(value("description", ""), "Description", 12000, false), status: choice(value("status", "todo"), STATUSES, "status"), priority: choice(value("priority", "medium"), PRIORITIES, "priority"), assigneeId, startDate, dueDate, labels, checklist, dependencyId };
}
function insertTask(ctx: FlowContext, workspaceId: string, data: ValidTask, taskId = uuid(), sourceKey: string | null = null, importId?: string, guard?: { sql: string; values: unknown[] }) {
  const at = stamp(); const fields = [taskId, workspaceId, data.projectId, data.title, data.description, data.status, data.priority, data.assigneeId, data.startDate, data.dueDate, JSON.stringify(data.labels), JSON.stringify(data.checklist), data.dependencyId, ctx.user.id, at, at, uuid(), sourceKey];
  const sql = "INSERT OR IGNORE INTO flow_tasks (id,workspace_id,project_id,title,description,status,priority,assignee_id,start_date,due_date,labels,checklist,dependency_id,version,created_by,created_at,updated_at,mutation_id,source_key) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,? WHERE "+WRITE_ACCESS+" AND EXISTS (SELECT 1 FROM flow_projects WHERE id=? AND workspace_id=?) AND (? IS NULL OR EXISTS (SELECT 1 FROM flow_members WHERE user_id=? AND workspace_id=?)) AND (? IS NULL OR EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND workspace_id=?)) AND (SELECT COUNT(*) FROM flow_tasks WHERE workspace_id=?)<1000" + (importId ? " AND EXISTS (SELECT 1 FROM flow_imports WHERE id=?)" : "") + (guard ? ` AND (${guard.sql})` : "");
  return ctx.db.prepare(sql).bind(...fields, workspaceId, ctx.user.id,data.projectId,workspaceId,data.assigneeId,data.assigneeId,workspaceId,data.dependencyId,data.dependencyId,workspaceId,workspaceId, ...(importId ? [importId] : []), ...(guard?.values ?? []));
}
async function capacity(ctx: FlowContext, workspaceId: string, added: number) {
  const row = await ctx.db.prepare("SELECT COUNT(*) AS total FROM flow_tasks WHERE workspace_id=?").bind(workspaceId).first<{total:number}>();
  if ((row?.total ?? 0) + added > 1000) throw new FlowError(409, "This workspace supports up to 1,000 tasks. Archive or export work before adding more.");
}
export async function mutate(ctx: FlowContext, payload: unknown): Promise<Record<string, unknown>> {
  const data = object(payload); const action = string(data.action, "Action", 60);
  if (action === "onboard") {
    const name = string(data.name, "Name", 100);
    await ctx.db.prepare("UPDATE flow_users SET name=?,onboarded=1 WHERE id=?").bind(name, ctx.user.id).run();
    return { ok: true };
  }
  if (action === "create_workspace") {
    const count = await ctx.db.prepare("SELECT COUNT(*) AS total FROM flow_workspaces WHERE created_by=?").bind(ctx.user.id).first<{total:number}>();
    if ((count?.total ?? 0) >= 20) throw new FlowError(409, "You can create up to 20 workspaces.");
    const workspaceId = uuid(), name = string(data.name, "Workspace name", 100), at = stamp();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,45) || "workspace";
    const gate="EXISTS (SELECT 1 FROM flow_workspaces WHERE id=?)";
    const result=await ctx.db.batch([
      ctx.db.prepare("INSERT INTO flow_workspaces (id,name,slug,created_by,created_at,revision) SELECT ?,?,?,?,?,1 WHERE (SELECT COUNT(*) FROM flow_workspaces WHERE created_by=?)<20").bind(workspaceId, name, `${slug}-${workspaceId.slice(0,6)}`, ctx.user.id, at,ctx.user.id),
      ctx.db.prepare("INSERT INTO flow_members (id,workspace_id,user_id,role,created_at) SELECT ?,?,?,'owner',? WHERE "+gate).bind(uuid(), workspaceId, ctx.user.id, at,workspaceId),
      logIf(ctx, workspaceId, "created the workspace",gate,[workspaceId]),
    ]);
    if(result[0].meta.changes!==1)throw new FlowError(409,"You can create up to 20 workspaces.");
    return { ok: true, id: workspaceId, workspaceId };
  }
  if (action === "join") {
    const token = string(data.token, "Invitation", 200); const hash = await digest(token); const at = stamp();
    const invite = await ctx.db.prepare("SELECT id,workspace_id AS workspaceId,email,role,expires_at AS expiresAt,used_by AS usedBy FROM flow_invites WHERE token_hash=?").bind(hash).first<{id:string;workspaceId:string;email:string;role:WorkspaceRole;expiresAt:string;usedBy:string|null}>();
    if (!invite || invite.usedBy || invite.expiresAt <= at) throw new FlowError(400, "This invitation has expired or has already been used.");
    if (invite.email !== ctx.user.email.toLowerCase()) throw new FlowError(403, "Sign in with the email address this invitation was sent to.");
    if (await ctx.db.prepare("SELECT id FROM flow_members WHERE workspace_id=? AND user_id=?").bind(invite.workspaceId, ctx.user.id).first()) throw new FlowError(409, "You already belong to this workspace.");
    const membershipId=uuid(),gate="EXISTS (SELECT 1 FROM flow_members WHERE id=?)";
    const result = await ctx.db.batch([
      ctx.db.prepare("UPDATE flow_invites SET used_by=?,used_at=? WHERE id=? AND email=? AND used_by IS NULL AND expires_at>?").bind(ctx.user.id, at, invite.id, ctx.user.email.toLowerCase(), at),
      ctx.db.prepare("INSERT OR IGNORE INTO flow_members (id,workspace_id,user_id,role,created_at) SELECT ?,workspace_id,?,role,? FROM flow_invites WHERE id=? AND used_by=? AND used_at=?").bind(membershipId,ctx.user.id,at,invite.id,ctx.user.id,at),
      revision(ctx,invite.workspaceId,gate,[membershipId]), logIf(ctx,invite.workspaceId,"joined the workspace",gate,[membershipId]),
    ]);
    if (result[0].meta.changes !== 1) throw new FlowError(409, "This invitation was used in another request.");
    return { ok: true, workspaceId: invite.workspaceId };
  }
  if (["comment", "update_task", "delete_task", "duplicate_task"].includes(action)) return changeTask(ctx, action, data);
  const workspaceId = string(data.workspaceId, "Workspace id", 100);
  const membership = await member(ctx, workspaceId, action !== "mark_read", ["invite","set_role","revoke_invite"].includes(action));
  if (action === "create_project") {
    const row = await ctx.db.prepare("SELECT COUNT(*) AS total FROM flow_projects WHERE workspace_id=?").bind(workspaceId).first<{total:number}>();
    if ((row?.total ?? 0) >= 100) throw new FlowError(409, "This workspace supports up to 100 projects.");
    const projectId = uuid(), name = string(data.name,"Project name",100), color = string(data.color ?? "#7068f3","Color",20);
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new FlowError(400,"Choose a valid hex color.");
    const gate="EXISTS (SELECT 1 FROM flow_projects WHERE id=?)";
    const result=await ctx.db.batch([ctx.db.prepare("INSERT INTO flow_projects (id,workspace_id,name,description,color,created_at) SELECT ?,?,?,?,?,? WHERE "+WRITE_ACCESS+" AND (SELECT COUNT(*) FROM flow_projects WHERE workspace_id=?)<100").bind(projectId,workspaceId,name,string(data.description ?? "","Description",4000,false),color,stamp(),workspaceId,ctx.user.id,workspaceId),logIf(ctx,workspaceId,`created project “${name}”`,gate,[projectId]),revision(ctx,workspaceId,gate,[projectId])]);
    if(result[0].meta.changes!==1)throw new FlowError(409,"Your workspace permission or project limit changed. Refresh before editing.");
    return {ok:true,id:projectId,projectId};
  }
  if (action === "create_task") {
    await capacity(ctx,workspaceId,1); const valid = await validateTask(ctx,workspaceId,data); const taskId = uuid();
    const gate="EXISTS (SELECT 1 FROM flow_tasks WHERE id=?)";
    const statements = [insertTask(ctx,workspaceId,valid,taskId),logIf(ctx,workspaceId,`created “${valid.title}”`,gate,[taskId],taskId),revision(ctx,workspaceId,gate,[taskId])];
    if (valid.assigneeId) statements.push(notify(ctx,workspaceId,valid.assigneeId,`${ctx.user.name} assigned you “${valid.title}”`,taskId,stamp(),gate,[taskId]));
    const result = await ctx.db.batch(statements);
    if (result[0].meta.changes !== 1) throw new FlowError(409,"Your workspace permission changed. Refresh before editing.");
    return {ok:true,id:taskId,taskId};
  }
  if (action === "invite") {
    const email = string(data.email,"Email",254).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FlowError(400,"Enter a valid email address.");
    const role = choice(data.role ?? "member",["admin","member","viewer"] as const,"role");
    if (role === "admin" && membership.role !== "owner") throw new FlowError(403,"Only owners can invite admins.");
    if (await ctx.db.prepare("SELECT m.id FROM flow_members m JOIN flow_users u ON u.id=m.user_id WHERE m.workspace_id=? AND u.email=?").bind(workspaceId,email).first()) throw new FlowError(409,"This person already belongs to the workspace.");
    const token = `${uuid()}${uuid()}`, id = uuid(), at = stamp(), expiresAt = new Date(Date.now()+7*86400000).toISOString();
    const active = await ctx.db.prepare("SELECT COUNT(*) AS total FROM flow_invites WHERE workspace_id=? AND used_by IS NULL AND expires_at>?").bind(workspaceId,at).first<{total:number}>();
    if ((active?.total ?? 0)>=100) throw new FlowError(409,"There are already 100 active invitations. Revoke unused invitations first.");
    const gate="EXISTS (SELECT 1 FROM flow_invites WHERE id=?)";
    const result=await ctx.db.batch([ctx.db.prepare("INSERT INTO flow_invites (id,workspace_id,email,role,token_hash,created_by,created_at,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM flow_members WHERE workspace_id=? AND user_id=? AND (role='owner' OR (role='admin' AND ?!='admin'))) AND (SELECT COUNT(*) FROM flow_invites WHERE workspace_id=? AND used_by IS NULL AND expires_at>?)<100 AND NOT EXISTS (SELECT 1 FROM flow_members m JOIN flow_users u ON m.user_id=u.id WHERE m.workspace_id=? AND u.email=?)").bind(id,workspaceId,email,role,await digest(token),ctx.user.id,at,expiresAt,workspaceId,ctx.user.id,role,workspaceId,at,workspaceId,email),logIf(ctx,workspaceId,`invited ${email} as ${role}`,gate,[id]),revision(ctx,workspaceId,gate,[id])]);
    if(result[0].meta.changes!==1)throw new FlowError(409,"Your permission or the invitation limit changed. Refresh before inviting.");
    return {ok:true,id,token,expiresAt};
  }
  if (action === "revoke_invite") {
    const result=await ctx.db.batch([ctx.db.prepare("DELETE FROM flow_invites WHERE id=? AND workspace_id=? AND used_by IS NULL AND "+ADMIN_ACCESS).bind(string(data.inviteId,"Invitation id",100),workspaceId,workspaceId,ctx.user.id),revision(ctx,workspaceId,ADMIN_ACCESS,[workspaceId,ctx.user.id])]);
    if(result[0].meta.changes!==1)throw new FlowError(409,"The invitation or your permission changed. Refresh before editing.");
    return {ok:true};
  }
  if (action === "set_role") {
    const target = await ctx.db.prepare("SELECT id,user_id AS userId,role FROM flow_members WHERE id=? AND workspace_id=?").bind(string(data.memberId,"Member id",100),workspaceId).first<MemberRow>();
    if (!target) throw new FlowError(404,"Member not found.");
    const role = choice(data.role,ROLES,"role");
    if ((target.role === "owner" || role === "owner" || target.role === "admin" || role === "admin") && membership.role !== "owner") throw new FlowError(403,"Only owners can change owner or admin roles.");
    const result = await ctx.db.batch([ctx.db.prepare("UPDATE flow_members SET role=? WHERE id=? AND workspace_id=? AND EXISTS (SELECT 1 FROM flow_members actor WHERE actor.workspace_id=? AND actor.user_id=? AND (actor.role='owner' OR (actor.role='admin' AND flow_members.role IN ('member','viewer') AND ? IN ('member','viewer')))) AND (role!='owner' OR ?='owner' OR (SELECT COUNT(*) FROM flow_members WHERE workspace_id=? AND role='owner')>1)").bind(role,target.id,workspaceId,workspaceId,ctx.user.id,role,role,workspaceId),revision(ctx,workspaceId)]);
    if (result[0].meta.changes !== 1) throw new FlowError(409,"Keep at least one workspace owner.");
    return {ok:true};
  }
  if (action === "mark_read") {
    const notificationId = data.notificationId ? string(data.notificationId,"Notification id",100) : null;
    await ctx.db.batch([ctx.db.prepare("UPDATE flow_notifications SET read=1 WHERE workspace_id=? AND user_id=?"+(notificationId?" AND id=?":"")).bind(workspaceId,ctx.user.id,...(notificationId?[notificationId]:[])),revision(ctx,workspaceId)]);
    return {ok:true};
  }
  if (action === "import_tasks") return importTasks(ctx,workspaceId,data);
  if (action === "sample_data") return sampleData(ctx,workspaceId);
  throw new FlowError(400,"Unknown workspace action.");
}

async function changeTask(ctx: FlowContext, action: string, data: Record<string,unknown>): Promise<Record<string,unknown>> {
  const prior = await task(ctx,string(data.taskId,"Task id",100),true), workspaceId = prior.workspaceId;
  if (data.workspaceId !== undefined && data.workspaceId !== workspaceId) throw new FlowError(400,"Task does not belong to this workspace.");
  if (action === "comment") {
    const body = string(data.body,"Comment",6000), id = uuid(), at = stamp();
    const recipients = await ctx.db.prepare("SELECT user_id AS userId FROM flow_comments WHERE task_id=? UNION SELECT created_by AS userId FROM flow_tasks WHERE id=? UNION SELECT assignee_id AS userId FROM flow_tasks WHERE id=? AND assignee_id IS NOT NULL").bind(prior.id,prior.id,prior.id).all<{userId:string}>();
    const gate="EXISTS (SELECT 1 FROM flow_comments WHERE id=?)";
    const result=await ctx.db.batch([ctx.db.prepare("INSERT INTO flow_comments (id,workspace_id,task_id,user_id,body,created_at) SELECT ?,?,?,?,?,? WHERE "+WRITE_ACCESS+" AND EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND workspace_id=?)").bind(id,workspaceId,prior.id,ctx.user.id,body,at,workspaceId,ctx.user.id,prior.id,workspaceId),logIf(ctx,workspaceId,`commented on “${prior.title}”`,gate,[id],prior.id,at),revision(ctx,workspaceId,gate,[id]),...recipients.results.map(r=>notify(ctx,workspaceId,r.userId,`${ctx.user.name} commented on “${prior.title}”`,prior.id,at,gate,[id]))]);
    if(result[0].meta.changes!==1)throw new FlowError(409,"This task or your permission changed. Refresh before commenting.");
    return {ok:true,id};
  }
  if (action === "delete_task") {
    const version = data.version;
    if (!Number.isInteger(version) || version !== prior.version) throw new FlowError(409,"This task changed. Refresh before deleting it.");
    // A transaction checks the optimistic version and removes dependent references together.
    const gate = "EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND version=?) AND "+WRITE_ACCESS;
    const gateValues=[prior.id,version,workspaceId,ctx.user.id];
    const result = await ctx.db.batch([
      ctx.db.prepare(`UPDATE flow_tasks SET dependency_id=NULL,version=version+1,updated_at=? WHERE dependency_id=? AND workspace_id=? AND ${gate}`).bind(stamp(),prior.id,workspaceId,...gateValues),
      ctx.db.prepare(`DELETE FROM flow_comments WHERE task_id=? AND workspace_id=? AND ${gate}`).bind(prior.id,workspaceId,...gateValues),
      ctx.db.prepare(`UPDATE flow_notifications SET task_id=NULL WHERE task_id=? AND workspace_id=? AND ${gate}`).bind(prior.id,workspaceId,...gateValues),
      ctx.db.prepare(`UPDATE flow_activity SET task_id=NULL WHERE task_id=? AND workspace_id=? AND ${gate}`).bind(prior.id,workspaceId,...gateValues),
      ctx.db.prepare("DELETE FROM flow_tasks WHERE id=? AND workspace_id=? AND version=? AND "+WRITE_ACCESS).bind(prior.id,workspaceId,version,workspaceId,ctx.user.id),
      revision(ctx,workspaceId),
    ]);
    if (result[4].meta.changes!==1) throw new FlowError(409,"This task changed. Refresh before deleting it.");
    await log(ctx,workspaceId,`deleted “${prior.title}”`).run();
    return {ok:true};
  }
  if (!Number.isInteger(data.version) || data.version!==prior.version) throw new FlowError(409,"This task changed in another session. Refresh and apply your changes again.");
  if (action === "duplicate_task") {
    await capacity(ctx, workspaceId, 1);
    const source = publicTask(prior);
    const valid = await validateTask(ctx, workspaceId, {
      ...source,
      title: `${source.title.slice(0, 233)} (copy)`,
      status: "todo",
      dependencyId: null,
      checklist: source.checklist.map(item => ({ id: uuid(), text: item.text, done: false })),
    });
    const taskId = uuid(), gate = "EXISTS (SELECT 1 FROM flow_tasks WHERE id=?)";
    const statements = [
      insertTask(ctx, workspaceId, valid, taskId, null, undefined, { sql: "EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND workspace_id=? AND version=?)", values: [prior.id, workspaceId, prior.version] }),
      logIf(ctx, workspaceId, `duplicated “${source.title}”`, gate, [taskId], taskId),
      revision(ctx, workspaceId, gate, [taskId]),
    ];
    if (valid.assigneeId) statements.push(notify(ctx, workspaceId, valid.assigneeId, `${ctx.user.name} assigned you “${valid.title}”`, taskId, stamp(), gate, [taskId]));
    const result = await ctx.db.batch(statements);
    if (result[0].meta.changes !== 1) throw new FlowError(409, "The source task, your permissions or workspace capacity changed. Refresh before duplicating.");
    return { ok: true, id: taskId, taskId };
  }
  const valid = await validateTask(ctx,workspaceId,data,publicTask(prior)), at = stamp(), mutationId = uuid();
  const safeDependency = valid.dependencyId ? " AND EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND workspace_id=?) AND NOT EXISTS (WITH RECURSIVE chain(id,dependency_id) AS (SELECT id,dependency_id FROM flow_tasks WHERE id=? AND workspace_id=? UNION SELECT t.id,t.dependency_id FROM flow_tasks t JOIN chain c ON t.id=c.dependency_id WHERE t.workspace_id=?) SELECT id FROM chain WHERE id=?)" : "";
  const update = ctx.db.prepare("UPDATE flow_tasks SET project_id=?,title=?,description=?,status=?,priority=?,assignee_id=?,start_date=?,due_date=?,labels=?,checklist=?,dependency_id=?,version=version+1,updated_at=?,mutation_id=? WHERE id=? AND workspace_id=? AND version=? AND EXISTS (SELECT 1 FROM flow_members WHERE workspace_id=? AND user_id=? AND role!='viewer')"+safeDependency).bind(valid.projectId,valid.title,valid.description,valid.status,valid.priority,valid.assigneeId,valid.startDate,valid.dueDate,JSON.stringify(valid.labels),JSON.stringify(valid.checklist),valid.dependencyId,at,mutationId,prior.id,workspaceId,prior.version,workspaceId,ctx.user.id,...(valid.dependencyId?[valid.dependencyId,workspaceId,valid.dependencyId,workspaceId,workspaceId,prior.id]:[]));
  const body = valid.status!==prior.status ? `moved “${valid.title}” to ${valid.status.replaceAll("_"," ")}` : `updated “${valid.title}”`;
  const statements = [update,ctx.db.prepare("INSERT INTO flow_activity (id,workspace_id,task_id,user_id,body,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND mutation_id=?)").bind(uuid(),workspaceId,prior.id,ctx.user.id,body,at,prior.id,mutationId),revision(ctx,workspaceId)];
  const recipients = new Set([valid.assigneeId,prior.createdBy].filter((id):id is string=>!!id && id!==ctx.user.id));
  for (const recipient of recipients) statements.push(ctx.db.prepare("INSERT INTO flow_notifications (id,workspace_id,user_id,task_id,body,read,created_at) SELECT ?,?,?,?,?,0,? WHERE EXISTS (SELECT 1 FROM flow_tasks WHERE id=? AND mutation_id=?) AND EXISTS (SELECT 1 FROM flow_members WHERE workspace_id=? AND user_id=?)").bind(uuid(),workspaceId,recipient,prior.id,`${ctx.user.name} ${body}`,at,prior.id,mutationId,workspaceId,recipient));
  const result = await ctx.db.batch(statements);
  if (result[0].meta.changes!==1) throw new FlowError(409,"This task or your permissions changed. Refresh before editing.");
  return {ok:true,id:prior.id,taskId:prior.id};
}
async function importTasks(ctx: FlowContext, workspaceId: string, data: Record<string,unknown>): Promise<Record<string,unknown>> {
  if (!Array.isArray(data.rows)||!data.rows.length||data.rows.length>200) throw new FlowError(400,"Import between 1 and 200 tasks at a time.");
  const requestId = string(data.requestId,"Import request id",100), source = string(data.source ?? "generic","Import source",40);
  if (!/^[a-zA-Z0-9._-]+$/.test(source)) throw new FlowError(400,"Use a simple import source name.");
  const previous = await ctx.db.prepare("SELECT id,count FROM flow_imports WHERE workspace_id=? AND request_id=?").bind(workspaceId,requestId).first<{id:string;count:number}>();
  if (previous) return {ok:true,created:0,skipped:data.rows.length,replayed:true};
  await capacity(ctx,workspaceId,data.rows.length);
  const rows: {value:ValidTask;sourceKey:string|null;id:string}[] = [];
  for (let i=0;i<data.rows.length;i++) {
    try {
      const row = object(data.rows[i]);
      const value = await validateTask(ctx,workspaceId,{...row,projectId:data.projectId ?? row.projectId});
      const externalId = row.externalId == null || row.externalId==="" ? null : string(row.externalId,"External id",180);
      rows.push({value,sourceKey:externalId?`${source}:${externalId}`:null,id:uuid()});
    } catch(error) { throw new FlowError(400,`Row ${i+1}: ${error instanceof FlowError?error.message:"Invalid task."}`); }
  }
  const batchId = uuid(), at = stamp();
  const gate="EXISTS (SELECT 1 FROM flow_imports WHERE id=?)";
  const statements = [ctx.db.prepare("INSERT OR IGNORE INTO flow_imports (id,workspace_id,request_id,source,user_id,created_at,count) SELECT ?,?,?,?,?,?,? WHERE "+WRITE_ACCESS+" AND (SELECT COUNT(*) FROM flow_tasks WHERE workspace_id=?)+?<=1000").bind(batchId,workspaceId,requestId,source,ctx.user.id,at,rows.length,workspaceId,ctx.user.id,workspaceId,rows.length),...rows.map(r=>insertTask(ctx,workspaceId,r.value,r.id,r.sourceKey,batchId)),logIf(ctx,workspaceId,`imported a task batch from ${source}`,gate,[batchId],null,at),revision(ctx,workspaceId,gate,[batchId])];
  const results = await ctx.db.batch(statements); const created = results.slice(1,rows.length+1).reduce((sum,r)=>sum+(r.meta.changes??0),0);
  if(results[0].meta.changes!==1){
    if(await ctx.db.prepare("SELECT id FROM flow_imports WHERE workspace_id=? AND request_id=?").bind(workspaceId,requestId).first())return {ok:true,created:0,skipped:rows.length,replayed:true};
    throw new FlowError(409,"Your workspace permission or task limit changed. Refresh before importing.");
  }
  return {ok:true,created,skipped:rows.length-created};
}
async function sampleData(ctx: FlowContext, workspaceId: string): Promise<Record<string,unknown>> {
  const already = await ctx.db.prepare("SELECT id FROM flow_projects WHERE workspace_id=? AND name='Website launch (sample)'").bind(workspaceId).first<{id:string}>();
  if (already) return {ok:true,projectId:already.id,replayed:true};
  await capacity(ctx,workspaceId,7); const projectId=uuid(),at=stamp(),today=at.slice(0,10);
  const day=(offset:number)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
  const examples:[string,TaskStatus,TaskPriority,string,number][]=[
    ["Define the launch goals","done","high","Write the audience, success measures and launch checklist.",1],
    ["Explore the visual direction","in_progress","high","Collect references and decide the core page structure.",3],
    ["Build the responsive homepage","todo","high","Translate the approved direction into a responsive page.",5],
    ["Review copy and accessibility","review","medium","Check content hierarchy, contrast and keyboard navigation.",6],
    ["Connect the contact form","todo","medium","Validate submissions and confirm the enquiry workflow.",7],
    ["Prepare the launch checklist","backlog","low","Record domain, analytics and quality checks before release.",9],
    ["Publish and review results","backlog","medium","Launch after approval and review the agreed success measures.",11],
  ];
  const gate="EXISTS (SELECT 1 FROM flow_projects WHERE id=?)";
  const result=await ctx.db.batch([ctx.db.prepare("INSERT INTO flow_projects (id,workspace_id,name,description,color,created_at) SELECT ?,?,'Website launch (sample)',?,'#7865e9',? WHERE "+WRITE_ACCESS+" AND NOT EXISTS (SELECT 1 FROM flow_projects WHERE workspace_id=? AND name='Website launch (sample)') AND (SELECT COUNT(*) FROM flow_projects WHERE workspace_id=?)<100 AND (SELECT COUNT(*) FROM flow_tasks WHERE workspace_id=?)+7<=1000").bind(projectId,workspaceId,"Sample project created at your request. Edit or delete these example tasks as you explore.",at,workspaceId,ctx.user.id,workspaceId,workspaceId,workspaceId),...examples.map(([title,status,priority,description,due])=>insertTask(ctx,workspaceId,{projectId,title,description:`Sample task: ${description}`,status,priority,assigneeId:ctx.user.id,startDate:today,dueDate:day(due),labels:["sample"],checklist:[],dependencyId:null})),logIf(ctx,workspaceId,"added the sample website launch project",gate,[projectId]),revision(ctx,workspaceId,gate,[projectId])]);
  if(result[0].meta.changes!==1){
    const existing=await ctx.db.prepare("SELECT id FROM flow_projects WHERE workspace_id=? AND name='Website launch (sample)'").bind(workspaceId).first<{id:string}>();
    if(existing)return {ok:true,projectId:existing.id,replayed:true};
    throw new FlowError(409,"Your workspace permission or capacity changed. Refresh before adding samples.");
  }
  return {ok:true,projectId,created:examples.length};
}
export async function readPayload(request: Request): Promise<unknown> {
  const reader=request.body?.getReader(); if (!reader) throw new FlowError(400,"A JSON body is required.");
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>1000000){await reader.cancel();throw new FlowError(413,"Request is too large; import at most 200 tasks.");}chunks.push(part.value);}
  const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new FlowError(400,"The request is not valid JSON.");}
}
export async function response(run:()=>Promise<unknown>,success=200):Promise<Response>{
  try{return Response.json(await run(),{status:success,headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});}catch(error){
    const known=error instanceof FlowError;return Response.json({error:known?error.message:"ProjectFlow could not complete this request. Please refresh and try again."},{status:known?error.status:500,headers:{"cache-control":"private, no-store"}});
  }
}

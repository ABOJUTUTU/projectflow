import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("flow_users", {
  id: text("id").primaryKey(), email: text("email").notNull(), name: text("name").notNull(),
  onboarded: integer("onboarded").notNull().default(0), createdAt: text("created_at").notNull(),
});
export const workspaces = sqliteTable("flow_workspaces", {
  id: text("id").primaryKey(), name: text("name").notNull(), slug: text("slug").notNull(),
  createdBy: text("created_by").notNull(), createdAt: text("created_at").notNull(), revision: integer("revision").notNull().default(0),
});
export const members = sqliteTable("flow_members", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  userId: text("user_id").notNull().references(() => users.id), role: text("role").notNull(), createdAt: text("created_at").notNull(),
}, t => [uniqueIndex("flow_member_unique").on(t.workspaceId, t.userId), index("flow_member_user").on(t.userId)]);
export const projects = sqliteTable("flow_projects", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  name: text("name").notNull(), description: text("description").notNull(), color: text("color").notNull(), createdAt: text("created_at").notNull(),
}, t => [index("flow_project_workspace").on(t.workspaceId)]);
export const tasks = sqliteTable("flow_tasks", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  projectId: text("project_id").notNull().references(() => projects.id), title: text("title").notNull(), description: text("description").notNull(),
  status: text("status").notNull(), priority: text("priority").notNull(), assigneeId: text("assignee_id"), startDate: text("start_date"), dueDate: text("due_date"),
  labels: text("labels").notNull().default("[]"), checklist: text("checklist").notNull().default("[]"), dependencyId: text("dependency_id"), version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull(), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(), mutationId: text("mutation_id").notNull(), sourceKey: text("source_key"),
}, t => [index("flow_task_workspace").on(t.workspaceId), index("flow_task_assignee").on(t.assigneeId), uniqueIndex("flow_task_source").on(t.workspaceId, t.sourceKey)]);
export const comments = sqliteTable("flow_comments", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id), taskId: text("task_id").notNull(),
  userId: text("user_id").notNull(), body: text("body").notNull(), createdAt: text("created_at").notNull(),
}, t => [index("flow_comment_workspace").on(t.workspaceId)]);
export const activity = sqliteTable("flow_activity", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id), taskId: text("task_id"),
  userId: text("user_id").notNull(), body: text("body").notNull(), createdAt: text("created_at").notNull(),
}, t => [index("flow_activity_workspace").on(t.workspaceId)]);
export const notifications = sqliteTable("flow_notifications", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id), userId: text("user_id").notNull(), taskId: text("task_id"),
  body: text("body").notNull(), read: integer("read").notNull().default(0), createdAt: text("created_at").notNull(),
}, t => [index("flow_notification_user").on(t.userId, t.workspaceId)]);
export const invites = sqliteTable("flow_invites", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id), email: text("email").notNull(),
  role: text("role").notNull(), tokenHash: text("token_hash").notNull(), createdBy: text("created_by").notNull(), createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(), usedBy: text("used_by"), usedAt: text("used_at"),
}, t => [uniqueIndex("flow_invite_token").on(t.tokenHash), index("flow_invite_workspace").on(t.workspaceId)]);
export const imports = sqliteTable("flow_imports", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id), requestId: text("request_id").notNull(),
  source: text("source").notNull(), userId: text("user_id").notNull(), createdAt: text("created_at").notNull(), count: integer("count").notNull(),
}, t => [uniqueIndex("flow_import_request").on(t.workspaceId, t.requestId)]);

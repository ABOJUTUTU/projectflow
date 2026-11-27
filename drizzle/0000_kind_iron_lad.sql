CREATE TABLE `flow_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`task_id` text,
	`user_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `flow_activity_workspace` ON `flow_activity` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `flow_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`task_id` text NOT NULL,
	`user_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `flow_comment_workspace` ON `flow_comments` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `flow_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`request_id` text NOT NULL,
	`source` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`count` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flow_import_request` ON `flow_imports` (`workspace_id`,`request_id`);--> statement-breakpoint
CREATE TABLE `flow_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_by` text,
	`used_at` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flow_invite_token` ON `flow_invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `flow_invite_workspace` ON `flow_invites` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `flow_members` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `flow_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flow_member_unique` ON `flow_members` (`workspace_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `flow_member_user` ON `flow_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `flow_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`task_id` text,
	`body` text NOT NULL,
	`read` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `flow_notification_user` ON `flow_notifications` (`user_id`,`workspace_id`);--> statement-breakpoint
CREATE TABLE `flow_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`color` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `flow_project_workspace` ON `flow_projects` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `flow_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`project_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`status` text NOT NULL,
	`priority` text NOT NULL,
	`assignee_id` text,
	`start_date` text,
	`due_date` text,
	`labels` text DEFAULT '[]' NOT NULL,
	`dependency_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`mutation_id` text NOT NULL,
	`source_key` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `flow_workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `flow_projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `flow_task_workspace` ON `flow_tasks` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `flow_task_assignee` ON `flow_tasks` (`assignee_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `flow_task_source` ON `flow_tasks` (`workspace_id`,`source_key`);--> statement-breakpoint
CREATE TABLE `flow_users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`onboarded` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `flow_workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL
);

-- Projects and tasks become one kind of item: a task, with optional sub-tasks.
ALTER TABLE "tasks" ADD COLUMN "number" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "task_id" uuid;--> statement-breakpoint
-- Each project becomes a top-level task with the same id, so links and notes still point at it.
INSERT INTO "tasks" ("id", "number", "title", "area", "status", "due_date", "flagged", "body", "sort", "completed_at", "created_at", "updated_at")
  SELECT "id", "number", "title", "area", "status", "due_date", "flagged", "body", "sort", "completed_at", "created_at", "updated_at" FROM "projects";--> statement-breakpoint
-- Tasks that belonged to a project become its sub-tasks (they take their area from the parent).
UPDATE "tasks" SET "parent_id" = "project_id" WHERE "project_id" IS NOT NULL;--> statement-breakpoint
UPDATE "tasks" SET "area" = NULL WHERE "parent_id" IS NOT NULL;--> statement-breakpoint
UPDATE "notes" SET "task_id" = "project_id" WHERE "project_id" IS NOT NULL;--> statement-breakpoint
UPDATE "links" SET "to_type" = 'task' WHERE "to_type" = 'project';--> statement-breakpoint
ALTER TABLE "notes" DROP CONSTRAINT "notes_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_project_id_projects_id_fk";--> statement-breakpoint
DROP INDEX "tasks_project";--> statement-breakpoint
ALTER TABLE "notes" DROP COLUMN "project_id";--> statement-breakpoint
ALTER TABLE "tasks" DROP COLUMN "project_id";--> statement-breakpoint
DROP TABLE "projects" CASCADE;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_id_tasks_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_parent" ON "tasks" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_number_unique" UNIQUE("number");

-- Tasks can have an optional time of day. Safe to run more than once.
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "due_time" text;--> statement-breakpoint
-- Waiting and Someday are retired: every task is simply open (or done). Someday tasks keep no date.
UPDATE "tasks" SET "due_date" = NULL WHERE "status" = 'someday';--> statement-breakpoint
UPDATE "tasks" SET "status" = 'open' WHERE "status" IN ('waiting', 'someday');

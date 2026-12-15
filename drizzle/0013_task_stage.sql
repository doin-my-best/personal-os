-- Tasks can carry one of your own status labels (Settings › Organize › Tasks). Safe to run more than once.
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "stage" text;

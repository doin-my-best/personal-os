-- Tasks can have an optional start date: from then until the due date, they show on Today. Safe to run more than once.
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "start_date" date;

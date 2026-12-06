-- Habits get a unit label, the weekdays they apply to, an optional area, and a note. Safe to run more than once.
ALTER TABLE "habits" ADD COLUMN IF NOT EXISTS "unit" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN IF NOT EXISTS "days" integer DEFAULT 127 NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN IF NOT EXISTS "area" text;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN IF NOT EXISTS "note" text DEFAULT '' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "habits" ADD CONSTRAINT "habits_area_areas_id_fk" FOREIGN KEY ("area") REFERENCES "public"."areas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

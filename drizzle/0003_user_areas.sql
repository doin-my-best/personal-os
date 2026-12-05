-- Areas become rows you manage. Every statement is safe to run more than once, so production can be
-- updated by hand first and the app's own migration then finds nothing left to do.
CREATE TABLE IF NOT EXISTS "areas" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"icon" text DEFAULT 'folder' NOT NULL,
	"color" text DEFAULT '#6B7280' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"numbered" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "areas" ("id", "name", "icon", "color", "sort", "numbered") VALUES
	('work', 'Work', 'briefcase', '#3E5FCB', 0, true),
	('home', 'Home', 'house', '#7A4FB5', 1, false),
	('family', 'Family', 'smile', '#D9822B', 2, false),
	('health', 'Health', 'pulse', '#C2417A', 3, false),
	('personal', 'Personal', 'user', '#1F8A70', 4, false)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "notes" ALTER COLUMN "area" SET DATA TYPE text USING "area"::text;
--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "area" SET DATA TYPE text USING "area"::text;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "notes" ADD CONSTRAINT "notes_area_areas_id_fk" FOREIGN KEY ("area") REFERENCES "public"."areas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "tasks" ADD CONSTRAINT "tasks_area_areas_id_fk" FOREIGN KEY ("area") REFERENCES "public"."areas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DROP TYPE IF EXISTS "public"."area";

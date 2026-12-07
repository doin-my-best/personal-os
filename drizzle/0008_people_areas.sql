-- People get first and last names, an area, optional details, and keep in touch. Safe to run more than once.
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "first_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "last_name" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "area" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "fields" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "keep_in_touch_weeks" integer;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "last_caught_up" text;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "people" ADD CONSTRAINT "people_area_areas_id_fk" FOREIGN KEY ("area") REFERENCES "public"."areas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
-- Existing people: split the name on its last space (one word stays a first name), tidying extra spaces.
UPDATE "people" SET
	"first_name" = CASE WHEN n ~ ' ' THEN regexp_replace(n, ' \S+$', '') ELSE n END,
	"last_name" = CASE WHEN n ~ ' ' THEN substring(n from '\S+$') ELSE NULL END,
	"name" = n
FROM (SELECT id AS pid, regexp_replace(btrim("name"), '\s+', ' ', 'g') AS n FROM "people") AS t
WHERE "people".id = t.pid AND "people"."first_name" = '';--> statement-breakpoint
-- And an area: Work for the old work kind, Personal for personal, when those areas exist; otherwise the first area.
UPDATE "people" p SET "area" = COALESCE(
	(SELECT a.id FROM "areas" a WHERE a.id = (CASE WHEN p.kind = 'personal' THEN 'personal' ELSE 'work' END)),
	(SELECT a.id FROM "areas" a ORDER BY a.sort, a.name LIMIT 1)
)
WHERE "area" IS NULL;

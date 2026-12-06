-- Days closed with "That'll do". Safe to run more than once.
CREATE TABLE IF NOT EXISTS "days" (
	"date" date PRIMARY KEY NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"went_well" text DEFAULT '' NOT NULL,
	"done_count" integer DEFAULT 0 NOT NULL
);

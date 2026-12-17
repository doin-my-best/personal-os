-- Each sign-in remembers which browser it came from and when it was last used, for Settings › Data › Devices. Safe to run more than once.
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "user_agent" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone;

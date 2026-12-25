ALTER TABLE "organisation" ADD COLUMN "erinnert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "zugehoerigkeit" ADD COLUMN "begonnen" boolean DEFAULT false NOT NULL;
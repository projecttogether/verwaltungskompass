ALTER TABLE "einheit" ADD COLUMN "begonnen_stufe" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "einheit" ADD COLUMN "abgeschlossen_stufe" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "einheit" ADD COLUMN "entfernt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "erinnert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "begonnen_stufe" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "abgeschlossen_stufe" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "zugehoerigkeit" ADD COLUMN "begonnen" boolean DEFAULT false NOT NULL;
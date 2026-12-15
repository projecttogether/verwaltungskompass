ALTER TABLE "bewertung" ADD COLUMN "vorherige_id" text;--> statement-breakpoint
ALTER TABLE "bewertung" ADD COLUMN "erinnerung_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bewertung" ADD CONSTRAINT "bewertung_vorherige_id_bewertung_id_fk" FOREIGN KEY ("vorherige_id") REFERENCES "public"."bewertung"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bewertung_erinnerung_idx" ON "bewertung" USING btree ("erinnerung_am");
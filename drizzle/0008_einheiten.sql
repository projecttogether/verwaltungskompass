CREATE TABLE "einheit" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"personen" integer NOT NULL,
	"link" text,
	"link_bis" timestamp with time zone,
	CONSTRAINT "einheit_link_unique" UNIQUE("link")
);
--> statement-breakpoint
ALTER TABLE "einladung" ADD COLUMN "einheit_id" text;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "kontext" jsonb;--> statement-breakpoint
ALTER TABLE "zugehoerigkeit" ADD COLUMN "einheit_id" text;--> statement-breakpoint
ALTER TABLE "einheit" ADD CONSTRAINT "einheit_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "einheit_org_idx" ON "einheit" USING btree ("org_id");--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_einheit_id_einheit_id_fk" FOREIGN KEY ("einheit_id") REFERENCES "public"."einheit"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zugehoerigkeit" ADD CONSTRAINT "zugehoerigkeit_einheit_id_einheit_id_fk" FOREIGN KEY ("einheit_id") REFERENCES "public"."einheit"("id") ON DELETE set null ON UPDATE no action;
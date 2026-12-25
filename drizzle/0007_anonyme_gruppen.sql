CREATE TABLE "anonyme_gruppe" (
	"org_id" text NOT NULL,
	"bewertung_id" text NOT NULL,
	"kategorie" text NOT NULL,
	"gruppe" text NOT NULL,
	CONSTRAINT "anonyme_gruppe_org_id_bewertung_id_kategorie_pk" PRIMARY KEY("org_id","bewertung_id","kategorie")
);
--> statement-breakpoint
ALTER TABLE "bewertung" ADD COLUMN "bindung" text;--> statement-breakpoint
ALTER TABLE "anonyme_gruppe" ADD CONSTRAINT "anonyme_gruppe_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonyme_gruppe" ADD CONSTRAINT "anonyme_gruppe_bewertung_id_bewertung_id_fk" FOREIGN KEY ("bewertung_id") REFERENCES "public"."bewertung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "anonyme_gruppe_bewertung_idx" ON "anonyme_gruppe" USING btree ("bewertung_id");--> statement-breakpoint
-- Existing shares keep their meaning. An assessment shared both ways stays
-- bound to the anonymous organisation, so it cannot be named there after a mode change.
UPDATE "bewertung" SET "bindung" = 'namentlich' FROM "freigabe" f JOIN "organisation" o ON o."id" = f."org_id" WHERE f."bewertung_id" = "bewertung"."id" AND o."modus" = 'namentlich';--> statement-breakpoint
UPDATE "bewertung" SET "bindung" = f."org_id" FROM "freigabe" f JOIN "organisation" o ON o."id" = f."org_id" WHERE f."bewertung_id" = "bewertung"."id" AND o."modus" = 'anonym';--> statement-breakpoint
-- Earlier averages were not recorded. Their contributions must not enter a new group, or the
-- difference between the old and the new average could show a single member.
INSERT INTO "anonyme_gruppe" ("org_id", "bewertung_id", "kategorie", "gruppe") SELECT f."org_id", f."bewertung_id", k, 'alt' FROM "freigabe" f JOIN "organisation" o ON o."id" = f."org_id" CROSS JOIN unnest(ARRAY['strategie', 'fuehrung', 'personal', 'digitalisierung', 'kooperation']) AS k WHERE o."modus" = 'anonym';

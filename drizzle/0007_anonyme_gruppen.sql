CREATE TABLE "anonyme_gruppe" (
	"org_id" text NOT NULL,
	"bewertung_id" text NOT NULL,
	"kategorie" text NOT NULL,
	"gruppe" text,
	"anzahl" integer NOT NULL,
	CONSTRAINT "anonyme_gruppe_org_id_bewertung_id_kategorie_pk" PRIMARY KEY("org_id","bewertung_id","kategorie")
);
--> statement-breakpoint
ALTER TABLE "anonyme_gruppe" ADD CONSTRAINT "anonyme_gruppe_bewertung_id_bewertung_id_fk" FOREIGN KEY ("bewertung_id") REFERENCES "public"."bewertung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "anonyme_gruppe_bewertung_idx" ON "anonyme_gruppe" USING btree ("bewertung_id");
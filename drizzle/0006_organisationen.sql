CREATE TABLE "einladung" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"email" text NOT NULL,
	"gueltig_bis" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "freigabe" (
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"bewertung_id" text NOT NULL,
	"stand" jsonb NOT NULL,
	"katalog" jsonb,
	"geteilt_am" timestamp with time zone NOT NULL,
	CONSTRAINT "freigabe_org_id_user_id_bewertung_id_pk" PRIMARY KEY("org_id","user_id","bewertung_id")
);
--> statement-breakpoint
CREATE TABLE "organisation" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"modus" text NOT NULL,
	"admin_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zugehoerigkeit" (
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "zugehoerigkeit_org_id_user_id_pk" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freigabe" ADD CONSTRAINT "freigabe_bewertung_id_bewertung_id_fk" FOREIGN KEY ("bewertung_id") REFERENCES "public"."bewertung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freigabe" ADD CONSTRAINT "freigabe_org_id_user_id_zugehoerigkeit_org_id_user_id_fk" FOREIGN KEY ("org_id","user_id") REFERENCES "public"."zugehoerigkeit"("org_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_admin_id_user_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zugehoerigkeit" ADD CONSTRAINT "zugehoerigkeit_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zugehoerigkeit" ADD CONSTRAINT "zugehoerigkeit_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "einladung_empfaenger_idx" ON "einladung" USING btree ("org_id","email");--> statement-breakpoint
CREATE INDEX "freigabe_bewertung_idx" ON "freigabe" USING btree ("bewertung_id");--> statement-breakpoint
CREATE INDEX "zugehoerigkeit_user_idx" ON "zugehoerigkeit" USING btree ("user_id");
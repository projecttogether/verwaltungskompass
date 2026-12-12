CREATE TABLE "nutzung" (
	"tag" date NOT NULL,
	"ereignis" text NOT NULL,
	"angemeldet" boolean NOT NULL,
	"anzahl" integer NOT NULL,
	CONSTRAINT "nutzung_tag_ereignis_angemeldet_pk" PRIMARY KEY("tag","ereignis","angemeldet")
);

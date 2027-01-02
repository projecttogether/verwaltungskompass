-- One statement, so that Postgres rewrites the table once.
ALTER TABLE "bewertung"
  ADD COLUMN "kopf" jsonb GENERATED ALWAYS AS (case jsonb_typeof("bewertung"."stand") when 'object' then "bewertung"."stand" - 'nachrichten' - 'katalog' - 'material' end) STORED,
  ADD COLUMN "nachrichten_anzahl" integer GENERATED ALWAYS AS (case jsonb_typeof("bewertung"."stand" -> 'nachrichten') when 'array' then jsonb_array_length("bewertung"."stand" -> 'nachrichten') else 0 end) STORED NOT NULL,
  ADD COLUMN "massnahmen_anzahl" integer GENERATED ALWAYS AS (case jsonb_typeof("bewertung"."stand" -> 'katalog' -> 'massnahmen') when 'array' then jsonb_array_length("bewertung"."stand" -> 'katalog' -> 'massnahmen') else 0 end) STORED NOT NULL,
  ADD COLUMN "fortschritt_status" jsonb GENERATED ALWAYS AS (jsonb_path_query_array("bewertung"."fortschritt", '$[*].status')) STORED NOT NULL;

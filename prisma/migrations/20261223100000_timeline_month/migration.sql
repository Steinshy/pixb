-- The month a file is listed under, as its first day. Kept by the database from the same dates as
-- "timeline_at" (a generated column can't read another one), so counting files per month can use
-- the library's own filters.
ALTER TABLE "medias"
  ADD COLUMN "timeline_month" DATE NOT NULL
  GENERATED ALWAYS AS (date_trunc('month', COALESCE("captured_at", "created_at"))::date) STORED;

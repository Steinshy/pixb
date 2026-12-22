-- When a photo or video was taken, read from its own metadata. NULL means the file has not been
-- read yet; scheduled maintenance fills it in, using the upload time when there is no date.
ALTER TABLE "medias" ADD COLUMN "captured_at" TIMESTAMP(3);

-- How big a photo or video looks (after rotation), read with the capture date; NULL when unknown
-- or not a picture. The viewer reserves this shape before the picture has loaded.
ALTER TABLE "medias" ADD COLUMN "width" INTEGER, ADD COLUMN "height" INTEGER;
-- Both or neither: a CHECK passes on NULL, so the pair is compared by itself.
ALTER TABLE "medias" ADD CONSTRAINT "medias_dimensions_check"
  CHECK (("width" IS NULL) = ("height" IS NULL) AND "width" > 0 AND "height" > 0);

-- Only pictures and videos carry a capture date; every other file is placed by its upload.
UPDATE "medias" SET "captured_at" = "created_at"
WHERE "mime_type" NOT LIKE 'image/%' AND "mime_type" NOT LIKE 'video/%';

-- The library timeline: the capture date once known, else the upload. Kept by the database, so
-- no write path has to remember it.
ALTER TABLE "medias"
  ADD COLUMN "timeline_at" TIMESTAMP(3) NOT NULL
  GENERATED ALWAYS AS (COALESCE("captured_at", "created_at")) STORED;

DROP INDEX "medias_user_id_created_at_id_idx";
DROP INDEX "medias_user_id_is_favorite_created_at_id_idx";
DROP INDEX "medias_user_id_is_shared_created_at_id_idx";

-- CreateIndex
CREATE INDEX "medias_user_id_timeline_at_id_idx" ON "medias"("user_id", "timeline_at", "id");

-- CreateIndex
CREATE INDEX "medias_user_id_is_favorite_timeline_at_id_idx" ON "medias"("user_id", "is_favorite", "timeline_at", "id");

-- CreateIndex
CREATE INDEX "medias_user_id_is_shared_timeline_at_id_idx" ON "medias"("user_id", "is_shared", "timeline_at", "id");

-- Maintenance reads the files still waiting for a capture date (and their size).
CREATE INDEX "medias_captured_at_pending_idx" ON "medias"("id") WHERE "captured_at" IS NULL;

-- Background media work (previews, playable video copies) that survives restarts. A row is
-- pending work; finishing deletes it, failing for good marks it. A claim is a lease: a worker
-- that dies leaves a job that becomes claimable again once `locked_until` passes, and only the
-- lease holder may finish it.
CREATE TABLE "media_jobs" (
    "id" BIGSERIAL NOT NULL,
    "media_id" BIGINT NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "locked_until" TIMESTAMP(3),
    "last_error" VARCHAR(500),
    "progress" SMALLINT,
    "failed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "media_jobs_kind_check" CHECK ("kind" IN ('preview', 'playback')),
    CONSTRAINT "media_jobs_attempts_check" CHECK ("attempts" >= 0),
    CONSTRAINT "media_jobs_lease_check" CHECK (("lease_id" IS NULL) = ("locked_until" IS NULL)),
    CONSTRAINT "media_jobs_progress_check" CHECK ("progress" BETWEEN 0 AND 100),
    -- A job that failed for good is kept as the record of it, and nothing works on it.
    CONSTRAINT "media_jobs_failed_check" CHECK ("failed_at" IS NULL OR "lease_id" IS NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "media_jobs_media_id_kind_key" ON "media_jobs"("media_id", "kind");

-- CreateIndex
CREATE INDEX "media_jobs_run_after_id_idx" ON "media_jobs"("run_after", "id");

-- AddForeignKey
ALTER TABLE "media_jobs" ADD CONSTRAINT "media_jobs_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "medias"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Pictures made before are made again where they were wrong: video posters in the video's own shape
-- instead of a 16:9 crop, and JPEG thumbnails turned the way the photo was taken. Playable copies
-- are queued by maintenance, only for videos that need one: a queued video waits in the viewer.
-- Times are stored in UTC, whatever time zone this database session uses.
INSERT INTO "media_jobs" ("media_id", "kind", "run_after")
SELECT "id", 'preview', now() AT TIME ZONE 'UTC' FROM "medias"
WHERE "mime_type" LIKE 'video/%' OR "mime_type" IN ('image/jpeg', 'image/jpg');

-- The words inside documents, so search can find them. A row means the document was read, even when
-- it holds no text (a scan). Kept apart from "medias", whose rows are listed all the time.
CREATE TABLE "media_texts" (
    "media_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "content" TEXT NOT NULL,
    CONSTRAINT "media_texts_pkey" PRIMARY KEY ("media_id"),
    CONSTRAINT "media_texts_media_id_user_id_fkey" FOREIGN KEY ("media_id", "user_id")
        REFERENCES "medias"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "media_texts_media_id_user_id_key" ON "media_texts"("media_id", "user_id");
CREATE INDEX "media_texts_content_idx" ON "media_texts" USING GIN ("content" gin_trgm_ops);

ALTER TABLE "media_jobs" DROP CONSTRAINT "media_jobs_kind_check";
ALTER TABLE "media_jobs" ADD CONSTRAINT "media_jobs_kind_check"
    CHECK ("kind" IN ('preview', 'playback', 'text'));

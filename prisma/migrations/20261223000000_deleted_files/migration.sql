-- A deleted file keeps its row for a while, so restoring it brings back its collections, cover,
-- favorite and links exactly as they were. NULL means the file is not deleted.
ALTER TABLE "medias" ADD COLUMN "deleted_at" TIMESTAMP(3);

-- Only deleted files are in this index: the owner's list and the scheduled removal stay quick
-- however large the library is.
CREATE INDEX "medias_deleted_idx" ON "medias"("user_id", "deleted_at") WHERE "deleted_at" IS NOT NULL;

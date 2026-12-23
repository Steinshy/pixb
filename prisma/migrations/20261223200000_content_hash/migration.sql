-- SHA-256 of a file's contents, to notice when the same file is added again. NULL until it has been
-- read; scheduled maintenance fills it in for files uploaded before this.
ALTER TABLE "medias" ADD COLUMN "content_hash" CHAR(64);
CREATE INDEX "medias_user_id_size_content_hash_idx" ON "medias"("user_id", "size", "content_hash");

-- A Live Photo is a photo and a short clip that carry the same ID from Apple. The clip keeps a row
-- of its own, pointing at its photo, and everything else about the pair belongs to the photo.
-- "live_id" is NULL until the file has been read and '' when it has none; scheduled maintenance
-- reads files uploaded before this.
ALTER TABLE "medias" ADD COLUMN "live_id" VARCHAR(64), ADD COLUMN "live_photo_id" BIGINT;
CREATE UNIQUE INDEX "medias_live_photo_id_key" ON "medias"("live_photo_id");
CREATE INDEX "medias_user_id_live_id_idx" ON "medias"("user_id", "live_id");
ALTER TABLE "medias" ADD CONSTRAINT "medias_live_photo_id_fkey" FOREIGN KEY ("live_photo_id")
    REFERENCES "medias"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- A clip is only ever reached through its photo, so it can't have a link of its own.
ALTER TABLE "medias" ADD CONSTRAINT "medias_live_clip_check"
    CHECK ("live_photo_id" IS NULL OR ("live_photo_id" <> "id" AND NOT "is_shared"));

-- A clip is deleted and restored with its photo, whichever query does it.
CREATE FUNCTION "medias_live_clip_follows"() RETURNS trigger AS $$
BEGIN
    UPDATE "medias" SET "deleted_at" = NEW."deleted_at" WHERE "live_photo_id" = NEW."id";
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "medias_live_clip_follows" AFTER UPDATE OF "deleted_at" ON "medias"
    FOR EACH ROW WHEN (OLD."deleted_at" IS DISTINCT FROM NEW."deleted_at")
    EXECUTE FUNCTION "medias_live_clip_follows"();

-- A shared file's link can ask for a password and stop working at a chosen time, like a
-- collection's. Both are NULL for a link without them, and cleared when sharing stops.
ALTER TABLE "medias"
  ADD COLUMN "share_password_digest" VARCHAR(255),
  ADD COLUMN "share_expires_at" TIMESTAMP(3);

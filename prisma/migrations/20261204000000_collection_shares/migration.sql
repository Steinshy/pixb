ALTER TABLE "collections"
  ALTER COLUMN "name" TYPE VARCHAR(100),
  ADD COLUMN "description" VARCHAR(500),
  ADD COLUMN "cover_media_id" BIGINT;

CREATE TABLE "collection_shares" (
    "id" BIGSERIAL NOT NULL,
    "uid" VARCHAR(64) NOT NULL,
    "collection_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "allow_download" BOOLEAN NOT NULL DEFAULT true,
    "password_digest" VARCHAR(255),
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "collection_shares_uid_key" ON "collection_shares"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "collection_shares_collection_id_key" ON "collection_shares"("collection_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_shares_collection_id_user_id_key" ON "collection_shares"("collection_id", "user_id");

-- CreateIndex
CREATE INDEX "collection_shares_user_id_created_at_idx" ON "collection_shares"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "collection_shares" ADD CONSTRAINT "collection_shares_collection_id_user_id_fkey"
FOREIGN KEY ("collection_id", "user_id") REFERENCES "collections"("id", "user_id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- PostgreSQL-only invariant (Prisma cannot express a column-list SET NULL): a collection's cover
-- must be one of its files, and it is cleared when that file leaves the collection or is deleted.
ALTER TABLE "collections" ADD CONSTRAINT "collections_cover_fkey"
FOREIGN KEY ("id", "cover_media_id") REFERENCES "collection_medias"("collection_id", "media_id")
ON DELETE SET NULL ("cover_media_id");

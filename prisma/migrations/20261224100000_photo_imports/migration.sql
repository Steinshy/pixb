-- A one-time import from another photo library that the server carries out itself. One row per
-- person: the next import replaces the finished one, and two can never run at once. While it runs
-- it holds an encrypted key to the other service, which the database refuses to keep afterwards.
-- The lease works like the one of "media_jobs".
CREATE TABLE "imports" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "state" VARCHAR(16) NOT NULL DEFAULT 'running',
    "address" VARCHAR(2000) NOT NULL,
    "secret" TEXT,
    "cursor" JSONB NOT NULL DEFAULT '{}',
    "total" INTEGER NOT NULL DEFAULT 0,
    "added" INTEGER NOT NULL DEFAULT 0,
    "existing" INTEGER NOT NULL DEFAULT 0,
    "left_out" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "problems" JSONB NOT NULL DEFAULT '[]',
    "error" VARCHAR(32),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "imports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "imports_source_check" CHECK ("source" IN ('immich')),
    CONSTRAINT "imports_state_check" CHECK ("state" IN ('running', 'done', 'failed', 'cancelled')),
    CONSTRAINT "imports_secret_check" CHECK ("state" = 'running' OR "secret" IS NULL),
    CONSTRAINT "imports_finished_check" CHECK (("state" = 'running') = ("finished_at" IS NULL)),
    CONSTRAINT "imports_attempts_check" CHECK ("attempts" >= 0),
    CONSTRAINT "imports_lease_check" CHECK (("lease_id" IS NULL) = ("locked_until" IS NULL)),
    CONSTRAINT "imports_released_check" CHECK ("state" = 'running' OR "lease_id" IS NULL),
    CONSTRAINT "imports_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "imports_user_id_key" ON "imports"("user_id");

-- Which files of the other library this one came from, so importing again skips them.
ALTER TABLE "medias" ADD COLUMN "source_keys" VARCHAR(80)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(80)[];
CREATE INDEX "medias_source_keys_idx" ON "medias" USING GIN ("source_keys");

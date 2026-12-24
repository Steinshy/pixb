import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { LibraryError, libraryId, libraryIds } from '@/lib/server/library';

type Destination = { before: bigint } | 'start' | 'end';

function destination(body: Record<string, unknown>): Destination {
  const { before, to } = body;
  if (typeof before === 'string' && to === undefined) return { before: libraryId(before) };
  if (before === undefined && (to === 'start' || to === 'end')) return to;
  throw new LibraryError('invalidInput', 422);
}

// Every change to a collection's files takes the same lock, so two moves can't mix.
async function inCollection(
  userId: bigint,
  id: bigint,
  change: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    if (!(await tx.collection.count({ where: { id, user_id: userId } })))
      throw new LibraryError('collectionNotFound', 404);
    await change(tx);
  });
}

/** Puts files, in the order given, before another file or at either end of the collection. */
export async function moveInCollection(userId: bigint, id: bigint, input: unknown) {
  const body = (input ?? {}) as Record<string, unknown>;
  const ids = libraryIds(body.ids);
  const to = destination(body);
  const before = typeof to === 'string' ? null : to.before;
  if (before !== null && ids.includes(before)) throw new LibraryError('invalidInput', 422);
  await inCollection(userId, id, async (tx) => {
    const members = before === null ? ids : [...ids, before];
    const found = await tx.collectionMedia.count({
      where: { collection_id: id, media_id: { in: members }, media: { deleted_at: null } },
    });
    if (found !== members.length) throw new LibraryError('notFound', 404);
    // Numbers the whole collection again: one statement, and only rows that move are written.
    // "current" is COLLECTION_ORDER in library.ts.
    await tx.$executeRaw`
      WITH "current" AS (
        SELECT cm."media_id", row_number() OVER (
          ORDER BY cm."position" ASC NULLS LAST, m."timeline_at" DESC, m."id" DESC
        ) AS "place"
        FROM "collection_medias" cm
        JOIN "medias" m ON m."id" = cm."media_id"
        WHERE cm."collection_id" = ${id}
      ), "target" AS (
        SELECT CASE
          WHEN ${to === 'start'} THEN 0
          WHEN ${to === 'end'} THEN (SELECT count(*) + 1 FROM "current")
          ELSE (SELECT "place" FROM "current" WHERE "media_id" = ${before}::bigint)
        END AS "place"
      ), "next" AS (
        SELECT c."media_id", row_number() OVER (
          ORDER BY
            CASE WHEN moved."n" IS NULL THEN c."place" ELSE "target"."place" END,
            moved."n" ASC NULLS LAST
        )::int AS "position"
        FROM "current" c
        CROSS JOIN "target"
        LEFT JOIN unnest(${ids}::bigint[]) WITH ORDINALITY AS moved("media_id", "n")
          ON moved."media_id" = c."media_id"
      )
      UPDATE "collection_medias" cm
      SET "position" = "next"."position"
      FROM "next"
      WHERE cm."collection_id" = ${id}
        AND cm."media_id" = "next"."media_id"
        AND cm."position" IS DISTINCT FROM "next"."position"`;
  });
}

/** Forgets the arrangement, which leaves the collection newest first. */
export async function resetCollectionOrder(userId: bigint, id: bigint) {
  await inCollection(userId, id, async (tx) => {
    await tx.collectionMedia.updateMany({
      where: { collection_id: id, position: { not: null } },
      data: { position: null },
    });
  });
}

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { DELETED_FILE_DAYS } from '@/lib/config/library';
import { LibraryError, libraryIds } from '@/lib/server/library';
import { logger } from '@/lib/server/logger';
import { rebuildUserCache } from '@/lib/server/medias/cache';
import { deleteMediaFiles } from '@/lib/server/medias/storage';

const BATCH_SIZE = 100;

/** Hides files everywhere at once, as deleteLibraryFile does for one. */
export async function deleteFiles(userId: bigint, rawIds: unknown): Promise<number> {
  const { count } = await prisma.media.updateMany({
    where: {
      id: { in: libraryIds(rawIds) },
      user_id: userId,
      deleted_at: null,
      live_photo_id: null,
    },
    data: { deleted_at: new Date() },
  });
  if (!count) throw new LibraryError('notFound', 404);
  return count;
}

export async function restoreFiles(userId: bigint, rawIds: unknown): Promise<number> {
  const { count } = await prisma.media.updateMany({
    where: {
      id: { in: libraryIds(rawIds) },
      user_id: userId,
      deleted_at: { not: null },
      live_photo_id: null,
    },
    data: { deleted_at: null },
  });
  if (!count) throw new LibraryError('notFound', 404);
  return count;
}

export async function deleteFilesForGood(userId: bigint, rawIds: unknown): Promise<number> {
  const count = await removeFiles({ id: { in: libraryIds(rawIds) }, user_id: userId });
  if (!count) throw new LibraryError('notFound', 404);
  return count;
}

/** Scheduled removal of files deleted more than DELETED_FILE_DAYS ago. */
export function removeExpiredFiles(
  stopping: () => boolean,
  where: Prisma.MediaWhereInput = {},
): Promise<number> {
  const cutoff = new Date(Date.now() - DELETED_FILE_DAYS * 24 * 60 * 60 * 1000);
  return removeFiles({ ...where, deleted_at: { lt: cutoff } }, stopping);
}

async function removeFiles(where: Prisma.MediaWhereInput, stopping = () => false): Promise<number> {
  // The clip of a Live Photo goes with its photo, below.
  const deleted = {
    AND: [where, { deleted_at: { not: null }, live_photo_id: null }],
  } satisfies Prisma.MediaWhereInput;
  const owners = new Set<bigint>();
  let removed = 0;
  let after = 0n;
  while (!stopping()) {
    const batch = await prisma.media.findMany({
      where: { ...deleted, id: { gt: after } },
      select: {
        id: true,
        user_id: true,
        file_data: true,
        live_clip: { select: { file_data: true } },
      },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    });
    if (!batch.length) break;
    for (const media of batch) {
      // The conditions are checked again here: a file restored meanwhile is kept.
      const photo = { ...deleted, id: media.id };
      const { count } = await prisma.media.deleteMany({
        where: media.live_clip ? { OR: [photo, { live_photo: { is: photo } }] } : photo,
      });
      if (!count) continue;
      removed += 1;
      owners.add(media.user_id);
      // The record is gone either way; a leftover file shows up in the orphan scan.
      for (const file of [media.file_data, media.live_clip?.file_data])
        if (file)
          await deleteMediaFiles(file).catch((error: unknown) =>
            logger.warn({ error, file }, 'Failed to delete media files'),
          );
    }
    after = batch[batch.length - 1].id;
  }
  for (const owner of owners) await rebuildUserCache(owner);
  return removed;
}

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { LibraryError, libraryIds } from '@/lib/server/library';

/** The same change for several files at once, as updateLibraryFile does for one. */
export async function updateFiles(userId: bigint, body: unknown): Promise<number> {
  const { ids, favorite } = (body ?? {}) as { ids?: unknown; favorite?: unknown };
  if (typeof favorite !== 'boolean')
    throw new LibraryError('invalidInput', 422, { favorite: ['must be true or false'] });
  const where = {
    id: { in: libraryIds(ids) },
    user_id: userId,
    deleted_at: null,
  } satisfies Prisma.MediaWhereInput;
  const { count } = await prisma.media.updateMany({ where, data: { is_favorite: favorite } });
  if (!count) throw new LibraryError('notFound', 404);
  return count;
}

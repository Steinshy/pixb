import type { Media, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

const BATCH_SIZE = 100;
// A first run may have a whole library to read. It pauses after this long, so the rest of the
// scheduled maintenance keeps its turn, and goes on at the next poll.
const RUN_MS = 5 * 60_000;

export type MaintenanceRun = { stopping: () => boolean; assertLock: () => void };
type PendingFile = Pick<Media, 'id' | 'user_id' | 'file_data' | 'mime_type'>;

/**
 * Reads files that miss something newer versions save at upload. `read` returns how many it
 * filled in. `done` is false when some are left for the next poll.
 */
export async function readPendingFiles(
  { stopping, assertLock }: MaintenanceRun,
  where: Prisma.MediaWhereInput,
  read: (media: PendingFile) => Promise<number>,
): Promise<{ done: boolean; filled: number }> {
  const deadline = Date.now() + RUN_MS;
  let after = 0n;
  let filled = 0;
  let done = false;
  while (!done && !stopping() && Date.now() < deadline) {
    assertLock();
    const pending = await prisma.media.findMany({
      // Moving past each batch leaves unreadable files for the next run instead of looping on them.
      where: { ...where, id: { gt: after } },
      select: { id: true, user_id: true, file_data: true, mime_type: true },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    });
    done = !pending.length;
    for (const media of pending) {
      assertLock();
      if (stopping() || Date.now() >= deadline) break;
      after = media.id;
      filled += await read(media);
    }
  }
  return { done, filled };
}

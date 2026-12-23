import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/server/logger';

const BATCH_SIZE = 100;
// A first run may have a whole library to read. It pauses after this long, so the rest of the
// scheduled maintenance keeps its turn, and goes on at the next poll.
const RUN_MS = 5 * 60_000;

/** SHA-256 of a stored file, or null when it can't be read. */
export async function readContentHash(path: string): Promise<string | null> {
  const hash = createHash('sha256');
  try {
    await pipeline(createReadStream(path), hash);
    return hash.digest('hex');
  } catch (error) {
    logger.warn({ error, file: path }, 'Could not read a file to recognize its copies');
    return null;
  }
}

/** Reads the files that have no hash yet. Returns false when some are left for the next poll. */
export async function fillContentHashes(
  stopping: () => boolean,
  assertLock: () => void,
): Promise<boolean> {
  const deadline = Date.now() + RUN_MS;
  let after = 0n;
  let filled = 0;
  let done = false;
  while (!done && !stopping() && Date.now() < deadline) {
    assertLock();
    const pending = await prisma.media.findMany({
      // Moving past each batch leaves unreadable files for the next run instead of looping on them.
      where: { content_hash: null, id: { gt: after } },
      select: { id: true, file_data: true },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    });
    done = !pending.length;
    for (const media of pending) {
      assertLock();
      if (stopping() || Date.now() >= deadline) break;
      after = media.id;
      const content_hash = await readContentHash(media.file_data);
      if (!content_hash) continue;
      // updateMany: a file removed meanwhile is skipped.
      filled += (await prisma.media.updateMany({ where: { id: media.id }, data: { content_hash } }))
        .count;
    }
  }
  if (filled) logger.info({ files: filled }, 'File contents read, to recognize copies');
  return done;
}

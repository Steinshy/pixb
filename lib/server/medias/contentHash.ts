import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { prisma } from '@/lib/db/prisma';
import { readPendingFiles, type MaintenanceRun } from '@/lib/server/medias/pendingFiles';
import { logger } from '@/lib/server/logger';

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
export async function fillContentHashes(run: MaintenanceRun): Promise<boolean> {
  const { done, filled } = await readPendingFiles(run, { content_hash: null }, async (media) => {
    const content_hash = await readContentHash(media.file_data);
    if (!content_hash) return 0;
    // updateMany: a file removed meanwhile is skipped.
    return (await prisma.media.updateMany({ where: { id: media.id }, data: { content_hash } }))
      .count;
  });
  if (filled) logger.info({ files: filled }, 'File contents read, to recognize copies');
  return done;
}

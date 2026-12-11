import { rm } from 'fs/promises';
import path from 'path';

import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/server/logger';
import { deleteMediaFiles } from '@/lib/server/medias/storage';
import { getMediaStorageDir } from '@/lib/server/storagePaths';

const FILE_DELETE_BATCH_SIZE = 50;

export async function deleteUserData(userId: bigint): Promise<void> {
  if (
    process.env.PIXB_LOCAL_DEV === '1' &&
    (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ===
      'admin@pixb.local'
  )
    throw new Error('The persistent development admin must not be deleted');
  // Page through the files by id so a large library never loads at once.
  let cursor: bigint | undefined;
  for (;;) {
    const batch = await prisma.media.findMany({
      where: { user_id: userId, ...(cursor === undefined ? {} : { id: { gt: cursor } }) },
      select: { id: true, file_data: true },
      orderBy: { id: 'asc' },
      take: FILE_DELETE_BATCH_SIZE,
    });
    if (!batch.length) break;
    cursor = batch[batch.length - 1].id;
    await Promise.all(
      batch.map((media) =>
        deleteMediaFiles(media.file_data).catch((err) =>
          logger.warn({ err, file: media.file_data }, 'Failed to delete media files'),
        ),
      ),
    );
    if (batch.length < FILE_DELETE_BATCH_SIZE) break;
  }

  // Delete DB records in a transaction (memberships cascade with media and collections)
  await prisma.$transaction([
    prisma.media.deleteMany({ where: { user_id: userId } }),
    prisma.collection.deleteMany({ where: { user_id: userId } }),
    prisma.apiKey.deleteMany({ where: { user_id: userId } }),
    prisma.session.deleteMany({ where: { user_id: userId } }),
  ]);

  // Delete avatar files and entire user storage directory
  const baseDir = await getMediaStorageDir();
  const userDir = path.join(baseDir, userId.toString());
  await rm(userDir, { recursive: true, force: true }).catch((err) =>
    logger.warn({ err, dir: userDir }, 'Failed to delete user storage directory'),
  );
}

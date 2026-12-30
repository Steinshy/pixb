import { access } from 'node:fs/promises';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/server/logger';
import { bytesOf, ifdReader, readExifBlock, readExifTags } from '@/lib/server/medias/exif';
import { readPendingFiles, type MaintenanceRun } from '@/lib/server/medias/pendingFiles';
import { lockUserQuota } from '@/lib/server/medias/quota';
import { readVideoTags } from '@/lib/server/medias/videoTags';

// A Live Photo is a photo and a clip that carry the same ID from Apple. PixB links the clip to its
// photo (`live_photo_id`) and shows the two as one file. Neither original is ever changed.

const PHOTO_TYPES = ['image/heic', 'image/heif', 'image/jpeg'];
const CLIP_TYPES = ['video/quicktime', 'video/mp4'];
// Copies of one Live Photo share its ID; more than this many are not looked at.
const SAME_ID_LIMIT = 20;

/** Apple's own block inside EXIF. Its tag list starts at byte 14 and counts from the block. */
async function photoLiveId(exif: Buffer): Promise<string | null> {
  const main = await readExifTags(bytesOf(exif));
  const note = main?.tags.get(0x927c);
  if (!main || !note) return null;
  const start = main.u32(note.value, 0);
  const block = exif.subarray(start, start + note.count);
  if (block.toString('latin1', 0, 10) !== 'Apple iOS\0') return null;
  const apple = ifdReader(bytesOf(block), block.toString('latin1', 12, 14) === 'II');
  return apple.ascii(await apple.ifd(14), 0x11);
}

/** The ID a photo and its clip share; '' for a file that isn't part of a Live Photo. */
export async function readLiveId(sourcePath: string, mimeType: string): Promise<string> {
  let id: string | null | undefined;
  try {
    if (PHOTO_TYPES.includes(mimeType)) {
      const exif = await readExifBlock(sourcePath, mimeType);
      id = exif && (await photoLiveId(exif));
    } else if (CLIP_TYPES.includes(mimeType))
      id = (await readVideoTags(sourcePath))['com.apple.quicktime.content.identifier'];
  } catch {
    // Damaged metadata never blocks an upload: the file simply stays on its own.
  }
  return id && /^[\w-]{1,64}$/.test(id) ? id : '';
}

const HALF = {
  collections: {
    select: {
      collection_id: true,
      position: true,
      collection: { select: { share: { select: { id: true } } } },
    },
  },
} satisfies Prisma.MediaInclude;
type Half = Prisma.MediaGetPayload<{ include: typeof HALF }>;

/** The shared collections a file is in, to compare two files. */
const audience = (file: Half) =>
  file.collections
    .filter(({ collection }) => collection.share)
    .map(({ collection_id }) => collection_id)
    .sort()
    .join();

/**
 * Links the photo and the clip with this ID, in either order of arrival. A file with a link of its
 * own, or in other shared collections than its other half, stays apart: no link ever starts
 * showing more than it did. The caller holds the owner's lock.
 */
export async function pairLivePhoto(
  tx: Prisma.TransactionClient,
  userId: bigint,
  liveId: string,
): Promise<void> {
  if (!liveId) return;
  const files = await tx.media.findMany({
    where: {
      user_id: userId,
      live_id: liveId,
      deleted_at: null,
      is_shared: false,
      live_photo_id: null,
      live_clip: { is: null },
    },
    include: HALF,
    orderBy: { id: 'asc' },
    take: SAME_ID_LIMIT,
  });
  const photos = files.filter((file) => PHOTO_TYPES.includes(file.mime_type));
  for (const clip of files.filter((file) => CLIP_TYPES.includes(file.mime_type))) {
    const at = photos.findIndex((photo) => audience(photo) === audience(clip));
    if (at >= 0) await link(tx, photos.splice(at, 1)[0], clip);
  }
}

/** What someone did with the clip while it was on its own moves to the photo. */
async function link(tx: Prisma.TransactionClient, photo: Half, clip: Half): Promise<void> {
  if (clip.collections.length) {
    await tx.collectionMedia.createMany({
      data: clip.collections.map(({ collection_id, position }) => ({
        collection_id,
        position,
        media_id: photo.id,
        user_id: photo.user_id,
      })),
      skipDuplicates: true,
    });
    await tx.collection.updateMany({
      where: { user_id: photo.user_id, cover_media_id: clip.id },
      data: { cover_media_id: photo.id },
    });
    await tx.collectionMedia.deleteMany({ where: { media_id: clip.id } });
  }
  if (clip.is_favorite && !photo.is_favorite)
    await tx.media.update({ where: { id: photo.id }, data: { is_favorite: true } });
  await tx.media.update({ where: { id: clip.id }, data: { live_photo_id: photo.id } });
}

/**
 * Pairs the Live Photos uploaded before PixB recognized them. Returns false when some files are
 * left for the next poll.
 */
export async function fillLivePhotos(run: MaintenanceRun): Promise<boolean> {
  const unread = { live_id: null, mime_type: { in: [...PHOTO_TYPES, ...CLIP_TYPES] } };
  const { done, filled } = await readPendingFiles(run, unread, async (media) => {
    // Storage that is away for a moment must not mark a whole library as having none.
    const readable = await access(media.file_data).then(
      () => true,
      () => false,
    );
    if (!readable) return 0;
    const live_id = await readLiveId(media.file_data, media.mime_type);
    return prisma.$transaction(async (tx) => {
      await lockUserQuota(tx, media.user_id);
      // updateMany: a file removed meanwhile is skipped.
      const { count } = await tx.media.updateMany({ where: { id: media.id }, data: { live_id } });
      if (count) await pairLivePhoto(tx, media.user_id, live_id);
      return count;
    });
  });
  if (filled) logger.info({ files: filled }, 'Files read, to recognize Live Photos');
  return done;
}

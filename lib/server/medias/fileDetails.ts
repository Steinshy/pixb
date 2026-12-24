import type { Media } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readCaptureDate } from '@/lib/server/medias/captureDate';
import { readMediaSize } from '@/lib/server/medias/dimensions';
import { needsPlaybackCopy } from '@/lib/server/medias/playback';

export type UnreadFile = Pick<Media, 'id' | 'file_data' | 'mime_type' | 'created_at'>;

/** What reading a file needs. */
export const UNREAD_FILE = {
  id: true,
  file_data: true,
  mime_type: true,
  created_at: true,
} as const;

/**
 * Reads a file's capture date (else its upload time) and size, and queues a playable copy for a
 * video browsers can't play. Done once: `captured_at` is set from then on.
 */
export async function fillFileDetails(media: UnreadFile): Promise<void> {
  const taken = await readCaptureDate(media.file_data, media.mime_type);
  const pictureSize = await readMediaSize(media.file_data, media.mime_type);
  const needsCopy = await needsPlaybackCopy(media.file_data, media.mime_type);
  // Only while still pending: a file deleted meanwhile is skipped, never recreated. The copy is
  // queued in the same write, so it can't be forgotten once the file counts as read.
  await prisma.media
    .update({
      where: { id: media.id, captured_at: null },
      data: {
        captured_at: taken ?? media.created_at,
        width: pictureSize?.width,
        height: pictureSize?.height,
        ...(needsCopy && {
          jobs: { createMany: { data: [{ kind: 'playback' }], skipDuplicates: true } },
        }),
      },
    })
    .catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code !== 'P2025') throw error;
    });
}

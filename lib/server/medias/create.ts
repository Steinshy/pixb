import { stat } from 'node:fs/promises';
import type { Prisma } from '@prisma/client';
import { getInstanceSettings } from '@/lib/server/instance';
import {
  storeMediaFileFromPath,
  deleteMediaFiles,
  MagicByteError,
} from '@/lib/server/medias/storage';
import { finalizeWithUserQuota } from '@/lib/server/medias/quota';
import { chooseCaptureDate, readCaptureDate } from '@/lib/server/medias/captureDate';
import { readContentHash } from '@/lib/server/medias/contentHash';
import { hasDocumentText } from '@/lib/server/medias/documentText';
import { readMediaSize } from '@/lib/server/medias/dimensions';
import { pairLivePhoto, readLiveId } from '@/lib/server/medias/livePhotos';
import { needsPlaybackCopy } from '@/lib/server/medias/playback';
import { generateUniqueMediaUid } from '@/lib/server/medias/uid';
import { wakeMediaJobs, type MediaJobKind } from '@/lib/server/medias/jobs';
import { assertStorageMove } from '@/lib/server/storageStatus';
import { getMediaStorageDir } from '@/lib/server/storagePaths';
import { FILE_DETAILS, hasThumbnail } from '@/lib/server/serializers/library';
import { resolveUploadMimeType } from '@/lib/utils/mimeTypes';
type Owner = { id: bigint; quota: number; cached_quota_used?: bigint | number | null };
type Options = {
  isShared?: boolean;
  validateMaxUploadSize?: boolean;
  collectionId?: bigint;
  uploadId?: string;
  filename?: string | null;
  knownSize?: number;
  /** When the photo was taken, according to the service it is imported from. */
  serviceDate?: Date | null;
  /** When it last changed there, for a file that nothing says when it was taken. */
  changedDate?: Date | null;
  isFavorite?: boolean;
  /** The file of another library this is (`immich:<id>`). */
  sourceKey?: string;
  /** Its SHA-256, when the caller has read it already. */
  contentHash?: string | null;
};
// Pictures, videos and PDFs get a thumbnail (and a poster or browser preview); other files, SVG
// drawings included, show a drawn tile. A video browsers can't play as it is also gets a playable
// copy, and a document is read for search.
async function jobsFor(path: string, mime: string): Promise<{ kind: MediaJobKind }[]> {
  const kinds: MediaJobKind[] = [];
  if (hasThumbnail(mime)) kinds.push('preview');
  if (hasThumbnail(mime) && (await needsPlaybackCopy(path, mime))) kinds.push('playback');
  if (hasDocumentText(mime)) kinds.push('text');
  return kinds.map((kind) => ({ kind }));
}
type CreatedFile = Prisma.MediaGetPayload<{ include: typeof FILE_DETAILS }>;
/** `data` is the new file, or the photo it joined when it is the clip of a Live Photo. */
export type MediaCreateResult =
  { data: CreatedFile } | { error: { message: string; status: number } };
async function validate(size: number): Promise<MediaCreateResult | null> {
  const settings = await getInstanceSettings();
  if (!Number.isSafeInteger(size) || size <= 0)
    return { error: { message: 'Invalid file size', status: 422 } };
  if (settings.maxUploadSize > 0 && size > settings.maxUploadSize * 1024 * 1024)
    return { error: { message: 'File exceeds upload limit', status: 413 } };
  return null;
}
async function finish(
  owner: Owner,
  stored: { path: string; filename: string; mimeType: string; size: number },
  options: Options,
): Promise<MediaCreateResult> {
  try {
    const uid = await generateUniqueMediaUid();
    // Read before the insert, so the file lands at its place in the timeline straight away.
    const uploadedAt = new Date();
    const ownDate = await readCaptureDate(stored.path, stored.mimeType);
    const capturedAt =
      chooseCaptureDate(ownDate, options.serviceDate) ?? options.changedDate ?? uploadedAt;
    const pictureSize = await readMediaSize(stored.path, stored.mimeType);
    const contentHash = options.contentHash ?? (await readContentHash(stored.path));
    const liveId = await readLiveId(stored.path, stored.mimeType);
    const jobs = await jobsFor(stored.path, stored.mimeType);
    const result = await finalizeWithUserQuota(owner, stored.size, async (tx) => {
      if (
        options.collectionId &&
        !(await tx.collection.findFirst({ where: { id: options.collectionId, user_id: owner.id } }))
      )
        throw new Error('Collection not found');
      const created = await tx.media.create({
        data: {
          uid,
          user_id: owner.id,
          filename: stored.filename,
          mime_type: stored.mimeType,
          size: stored.size,
          file_data: stored.path,
          content_hash: contentHash,
          live_id: liveId,
          is_shared: options.isShared ?? false,
          is_favorite: options.isFavorite ?? false,
          upload_id: options.uploadId,
          source_keys: options.sourceKey ? [options.sourceKey] : [],
          created_at: uploadedAt,
          captured_at: capturedAt,
          width: pictureSize?.width,
          height: pictureSize?.height,
          collections: options.collectionId
            ? { create: { collection_id: options.collectionId } }
            : undefined,
          // Previews are made in the background, by a job stored with the file itself.
          jobs: { create: jobs },
        },
        include: FILE_DETAILS,
      });
      if (!liveId) return created;
      await pairLivePhoto(tx, owner.id, liveId);
      const { live_photo, ...file } = await tx.media.findUniqueOrThrow({
        where: { id: created.id },
        include: { ...FILE_DETAILS, live_photo: { include: FILE_DETAILS } },
      });
      return live_photo ?? file;
    });
    if (!result.ok) {
      await deleteMediaFiles(stored.path);
      return { error: { message: result.message, status: result.status } };
    }
    wakeMediaJobs();
    return { data: result.data };
  } catch (e) {
    await deleteMediaFiles(stored.path).catch(() => {});
    if (e instanceof Error && e.message === 'Collection not found')
      return { error: { message: e.message, status: 404 } };
    throw e;
  }
}
export async function createMediaFromPath(
  owner: Owner,
  source: string,
  name: string,
  mime: string,
  options: Options = {},
): Promise<MediaCreateResult> {
  const info = await stat(source).catch(() => null);
  if (!info) return { error: { message: 'Upload not found', status: 404 } };
  const issue = await validate(info.size);
  if (issue) return issue;
  try {
    await assertStorageMove(source, await getMediaStorageDir(), info.size);
    // Browsers and API clients often send no type (HEIC, MKV, camera files); the name then tells.
    const type = resolveUploadMimeType(name, mime);
    return await finish(owner, await storeMediaFileFromPath(source, name, type, owner.id), options);
  } catch (e) {
    if (e instanceof MagicByteError) return { error: { message: e.message, status: 422 } };
    throw e;
  }
}

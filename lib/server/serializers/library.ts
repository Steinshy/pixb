import type { Media, Prisma } from '@prisma/client';
import type { FileKind, LibraryFile } from '@/types/library';
import { mediaUrlExtension } from '@/lib/server/medias/urls';
import { isText, needsBrowserPreview } from '@/lib/utils/mimeTypes';

/** PDFs open in the browser's reader, text in PixB's, HEIC and TIFF as a WebP, a video as its
 * playable copy. */
export function hasBrowserPreview(mime: string): boolean {
  return (
    mime === 'application/pdf' ||
    isText(mime) ||
    mime.startsWith('video/') ||
    needsBrowserPreview(mime)
  );
}
/** Photos, videos and PDFs (their first page) have a picture for their tile. */
export function hasThumbnail(mime: string): boolean {
  return ['image', 'video'].includes(fileKind(mime)) || mime === 'application/pdf';
}
/** A photo's or video's displayed size, when known; the columns are set together or not at all. */
export function mediaDimensions(media: Pick<Media, 'width' | 'height'>) {
  return media.width && media.height ? { width: media.width, height: media.height } : null;
}
export function fileKind(mime: string): FileKind {
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    /officedocument|msword|opendocument/.test(mime)
  )
    return 'document';
  return 'other';
}
/** What `libraryFile` needs besides the file's own row. */
export const FILE_DETAILS = {
  collections: { select: { collection_id: true } },
  live_clip: { select: { size: true } },
} satisfies Prisma.MediaInclude;
/** A Live Photo is its photo and its clip together. */
export function fullSize(media: Pick<Media, 'size'> & LiveClip): bigint {
  return media.size + (media.live_clip?.size ?? 0n);
}
type LiveClip = { live_clip?: { size: bigint } | null };
export function libraryFile(
  media: Media & LiveClip & { collections?: { collection_id: bigint }[] },
  base = '',
): LibraryFile {
  const kind = fileKind(media.mime_type);
  const uid = encodeURIComponent(media.uid);
  const filename = `${uid}${mediaUrlExtension(media.filename, media.mime_type)}`;
  return {
    id: media.id.toString(),
    name: media.filename,
    mime: media.mime_type,
    size: fullSize(media).toString(),
    createdAt: media.created_at.toISOString(),
    timelineAt: media.timeline_at.toISOString(),
    kind,
    dimensions: mediaDimensions(media),
    favorite: media.is_favorite,
    shared: media.is_shared,
    passwordProtected: Boolean(media.share_password_digest),
    expiresAt: media.share_expires_at?.toISOString() ?? null,
    collections: media.collections?.map((c) => c.collection_id.toString()) ?? [],
    links: {
      original: `${base}/raw/${filename}`,
      download: `${base}/dl/${filename}`,
      thumbnail: hasThumbnail(media.mime_type) ? `${base}/thumb/${uid}` : null,
      poster: kind === 'video' ? `${base}/cover/${uid}` : null,
      preview: hasBrowserPreview(media.mime_type) ? `${base}/preview/${uid}` : null,
      live: media.live_clip ? `${base}/live/${uid}` : null,
      share: `${base}/s/${filename}`,
    },
  };
}

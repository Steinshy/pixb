import type { Media } from '@prisma/client';
import type { FileKind, LibraryFile } from '@/types/library';
import { mediaUrlExtension } from '@/lib/server/medias/urls';
import { needsBrowserPreview } from '@/lib/utils/mimeTypes';

/** PDFs open in the browser's reader, HEIC as a WebP made from it, a video as its playable copy. */
export function hasBrowserPreview(mime: string): boolean {
  return mime === 'application/pdf' || mime.startsWith('video/') || needsBrowserPreview(mime);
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
export function libraryFile(
  media: Media & { collections?: { collection_id: bigint }[] },
  base = '',
): LibraryFile {
  const kind = fileKind(media.mime_type);
  const uid = encodeURIComponent(media.uid);
  const filename = `${uid}${mediaUrlExtension(media.filename, media.mime_type)}`;
  return {
    id: media.id.toString(),
    name: media.filename,
    mime: media.mime_type,
    size: media.size.toString(),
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
      share: `${base}/s/${filename}`,
    },
  };
}

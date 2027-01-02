import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { prisma } from '@/lib/db/prisma';
import { authorizeMediaRequestAccess } from '@/lib/server/medias/accessKey';
import {
  ensureMediaThumbnail,
  ensureMediaCover,
  ensureMediaPreview,
} from '@/lib/server/medias/storage';
import { findPlaybackCopy } from '@/lib/server/medias/playback';
import {
  clipName,
  disposition,
  nameWithoutExtension,
  safeFileName,
} from '@/lib/server/downloads/names';
import { zipResponse } from '@/lib/server/downloads/zipResponse';
import { getMediaStorageDir, isInside } from '@/lib/server/storagePaths';
import { mediaUidFromPath } from '@/lib/server/medias/urls';
import { bareMimeType, isInlineType, isText, needsBrowserPreview } from '@/lib/utils/mimeTypes';

// `preview` is what a browser can show in place of the original: a PDF as itself, any text as plain
// text, a WebP made from an image browsers can't display (HEIC, TIFF), or for a video its playable
// copy once made, else the original. Anything else has no preview. `live` is the same for the clip
// of a Live Photo.
export type FileVariant = 'original' | 'thumb' | 'cover' | 'preview' | 'live';
const STRICT_POLICY = "default-src 'none'; frame-ancestors 'self'; sandbox";

// What the browser may do with the file when it opens it. Chrome refuses a sandboxed PDF, and a
// sandboxed video or sound opened in a tab could not load itself again with the session cookie.
function contentPolicy(mime: string, inline: boolean): string {
  if (inline && mime === 'application/pdf') return "frame-ancestors 'self'";
  if (inline && /^(video|audio)\//.test(mime))
    return "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
  // The browser's picture viewer centers and fits with its own inline styles.
  if (inline) return `${STRICT_POLICY}; style-src 'unsafe-inline'`;
  return STRICT_POLICY;
}

/** A stored file's path, refused when it leads outside the media folder. */
export async function mediaFilePath(file: string): Promise<string> {
  if (!isInside(await getMediaStorageDir(), file)) throw new Error('Invalid file path');
  return file;
}
/** Both originals of a Live Photo; null when its clip can't be read, so the photo comes alone. */
async function livePhotoZip(
  request: Request | undefined,
  photo: { filename: string; file_data: string; timeline_at: Date },
  clip: { filename: string; file_data: string },
): Promise<Response | null> {
  const names = [photo.filename, clipName(photo.filename, clip.filename)];
  const entries = await Promise.all(
    [photo, clip].map(async (file, index) => {
      const path = await mediaFilePath(file.file_data);
      const { size } = await stat(path);
      return { name: safeFileName(names[index]), path, size, date: photo.timeline_at };
    }),
  ).catch(() => null);
  if (!entries) return null;
  const response = zipResponse(request, entries, nameWithoutExtension(photo.filename));
  // File routes get no policy from the app's headers, so each answer brings its own.
  response.headers.set('Content-Security-Policy', STRICT_POLICY);
  return response;
}
export async function serveFile({
  virtualPath,
  variant,
  download = false,
  request,
  requestHeaders,
  authorize,
}: {
  virtualPath: string;
  variant: FileVariant;
  download?: boolean;
  request?: Request;
  requestHeaders?: Headers;
  urlParams?: URLSearchParams;
  authorize?: (media: {
    id: bigint;
    user_id: bigint;
    is_shared: boolean;
    mime_type: string;
  }) => Promise<boolean>;
}) {
  const uid = mediaUidFromPath(virtualPath);
  if (!uid) return new Response(null, { status: 404 });
  const media = await prisma.media.findFirst({
    where: { uid },
    include: { live_clip: true },
  });
  if (!media) return new Response(null, { status: 404 });
  // Only its owner still sees a deleted file, to decide what to restore. No link opens it.
  const access = authorize ? null : await authorizeMediaRequestAccess(media, request);
  const allowed = access ? access.ok : await authorize!(media);
  if (!allowed || (media.deleted_at && !(access?.ok && access.owns)))
    return new Response(null, { status: 404 });
  const live = variant === 'live';
  if (live && !media.live_clip) return new Response(null, { status: 404 });
  if (download && media.live_clip) {
    const both = await livePhotoZip(request, media, media.live_clip);
    if (both) return both;
  }
  const source = live ? media.live_clip! : media;
  let file = source.file_data,
    // Files saved earlier may carry parameters or capitals.
    mime = bareMimeType(source.mime_type);
  const pdf = variant === 'preview' && mime === 'application/pdf';
  const text = variant === 'preview' && isText(mime);
  const video = live || (variant === 'preview' && mime.startsWith('video/'));
  const converted = variant === 'preview' && !pdf && !text && !video;
  if (converted && !needsBrowserPreview(mime)) return new Response(null, { status: 404 });
  // An HTML file shows its source: it never runs as a page.
  if (text) mime = 'text/plain';
  await mediaFilePath(file);
  // What a video's preview is, for the viewer: `ready` (the copy), `pending` (being made), or
  // `original` (plays as it is, or could not be converted).
  let playback: { state: 'ready' | 'pending' | 'original'; progress?: number | null } | null = null;
  if (video) {
    const copy = await findPlaybackCopy(file);
    if (copy) {
      file = copy;
      mime = 'video/mp4';
      playback = { state: 'ready' };
    } else {
      const job = await prisma.mediaJob.findUnique({
        where: { media_id_kind: { media_id: source.id, kind: 'playback' } },
        select: { progress: true, failed_at: true },
      });
      playback =
        job && !job.failed_at
          ? { state: 'pending', progress: job.progress }
          : { state: 'original' };
    }
  }
  if (variant === 'thumb' || variant === 'cover' || converted) {
    const generate =
      variant === 'thumb'
        ? ensureMediaThumbnail
        : variant === 'cover'
          ? ensureMediaCover
          : ensureMediaPreview;
    const generated = await generate(file, mime).catch(() => null);
    if (!generated) return new Response(null, { status: 404 });
    file = generated;
    mime = 'image/webp';
  }
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return new Response(null, { status: 404 });
  // A PDF is shown only as its own preview; the original is a download.
  const inline = !download && (pdf || isInlineType(mime));
  const headers = new Headers({
    'Content-Type': mime,
    'Content-Disposition': disposition(inline ? 'inline' : 'attachment', source.filename),
    'Content-Length': String(info.size),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    'Content-Security-Policy': contentPolicy(mime, inline),
  });
  if (playback) {
    headers.set('X-PixB-Playback', playback.state);
    if (playback.progress != null)
      headers.set('X-PixB-Playback-Progress', String(playback.progress));
  }
  let start = 0,
    end = info.size - 1,
    status = 200;
  const range = (request?.headers || requestHeaders)?.get('range');
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2]))
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${info.size}`, 'Cache-Control': 'no-store' },
      });
    start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start > end ||
      start >= info.size
    )
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${info.size}`, 'Cache-Control': 'no-store' },
      });
    status = 206;
    headers.set('Content-Range', `bytes ${start}-${end}/${info.size}`);
    headers.set('Content-Length', String(end - start + 1));
  }
  if (request?.method === 'HEAD') return new Response(null, { status, headers });
  const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
  return new Response(stream, { status, headers });
}

import crypto from 'crypto';
import { spawn } from 'child_process';
import {
  copyFile,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'fs/promises';
import path from 'path';
import { fileTypeFromBuffer } from 'file-type';

import {
  IMAGE_TYPES,
  isBmp,
  isHeif,
  MIME_EXTENSION_MAP,
  needsBrowserPreview,
} from '@/lib/utils/mimeTypes';
import { toSdrFilter, type VideoColor } from '@/lib/server/medias/hdr';
import { renderPdfPage } from '@/lib/server/medias/pdfPage';
import { acquirePreviewSlot, releasePreviewSlot } from '@/lib/server/medias/previews';
import {
  getMediaDerivativePath,
  getMediaStorageDir,
  MEDIA_DERIVATIVE_DIRS,
  type MediaDerivative,
} from '@/lib/server/storagePaths';
import { assertStorageCapacity } from '@/lib/server/storageStatus';
const THUMB_SIZE = 200;
// Text needs more pixels than a photo to look like text.
const PDF_THUMB = { width: 400, height: 566 }; // A4
// Long edge of the browser preview made for images browsers can't display (HEIC, TIFF).
const PREVIEW_EDGE = 2048;
// Long edge of a video's poster. The poster keeps the video's own shape: a browser sizes the player
// by its poster until playback starts, so a cropped one would show a portrait video in a
// landscape box. Small videos keep their size.
const COVER_EDGE = 1280;

// MIME types that file-type cannot detect (text-based formats) — fall back to declared MIME
const TEXT_BASED_MIMES = new Set([
  'text/plain',
  'text/csv',
  'text/html',
  'text/css',
  'text/javascript',
  'application/json',
  'application/xml',
  'text/xml',
  'text/markdown',
  // file-type reads an SVG that opens with an XML declaration (Inkscape, Illustrator) as XML.
  'image/svg+xml',
]);

async function validateTextFile(filePath: string): Promise<void> {
  const fh = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await fh.read(buffer, 0, 512, 0);
    // UTF-16 text is half zero bytes; its byte-order mark says so.
    const utf16 =
      bytesRead >= 2 &&
      ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff));
    // Check for null bytes which indicate binary content, not text
    for (let i = 0; i < bytesRead && !utf16; i++) {
      if (buffer[i] === 0) {
        throw new MagicByteError('File contains binary content but was declared as text');
      }
    }
  } finally {
    await fh.close();
  }
}

async function detectType(filePath: string) {
  const fh = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(4100);
    await fh.read(buffer, 0, 4100, 0);
    return await fileTypeFromBuffer(buffer);
  } finally {
    await fh.close();
  }
}

/**
 * Checks the file's first bytes against its declared type and returns the type to store.
 * Throws MagicByteError when the bytes contradict the declared kind of file.
 */
export async function validateMagicBytes(filePath: string, declaredMime: string): Promise<string> {
  // An unknown type claims nothing, so nothing can contradict it: the file is kept and served
  // only as a download. A camera RAW, PSD or AVIF the browser has no type for lands here.
  if (declaredMime === 'application/octet-stream') return declaredMime;
  if (TEXT_BASED_MIMES.has(declaredMime)) {
    try {
      await validateTextFile(filePath);
    } catch (error) {
      // Mega Drive games are named .md too, and aren't text.
      if (declaredMime === 'text/markdown' && error instanceof MagicByteError)
        return 'application/x-genesis-rom';
      // Google Photos turns an SVG into a PNG and keeps its name.
      const picture = declaredMime === 'image/svg+xml' && (await detectType(filePath))?.mime;
      if (picture && IMAGE_TYPES.includes(picture)) return picture;
      throw error;
    }
    return declaredMime;
  }

  const result = await detectType(filePath);
  if (result && result.mime !== declaredMime) {
    // Allow close MIME variants (e.g., video/mp4 vs video/quicktime)
    const declaredCategory = declaredMime.split('/')[0];
    const detectedCategory = result.mime.split('/')[0];
    // WebM has one header for sound and video, always detected as video.
    const isWebmAudio = declaredMime === 'audio/webm' && result.mime === 'video/webm';
    if (declaredCategory !== detectedCategory && !isWebmAudio) {
      throw new MagicByteError(
        `File content (${result.mime}) does not match declared type (${declaredMime})`,
      );
    }
    // A picture saved under another image extension (an iPhone HEIC named .jpg) is kept as what
    // it is, so it gets the previews its real format needs.
    if (detectedCategory === 'image' && IMAGE_TYPES.includes(result.mime)) return result.mime;
  }
  return declaredMime;
}

export class MagicByteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MagicByteError';
  }
}

type Sharp = import('sharp').Sharp;

async function getSharpFactory() {
  return (await import('sharp')).default;
}

function safeFilename(name: string): string {
  let safe = name.replace(/[\\/]/g, '_').replace(/\.\./g, '_');
  // Remove null bytes and control characters
  // eslint-disable-next-line no-control-regex
  safe = safe.replace(/[\x00-\x1f\x7f]/g, '');
  return safe;
}

function resolveExtension(filename: string, mimeType?: string | null): string {
  const ext = path.extname(filename || '');
  if (ext) return ext;
  if (mimeType && MIME_EXTENSION_MAP[mimeType]) return MIME_EXTENSION_MAP[mimeType];
  return '';
}

function randomName(): string {
  return crypto.randomBytes(16).toString('hex');
}

async function buildStoragePath(
  userId: bigint,
  baseName: string,
  extension: string,
): Promise<string> {
  const baseDir = await getMediaStorageDir();
  const dir = path.join(baseDir, userId.toString(), 'media');
  const fileName = `${baseName}${extension}`;
  return path.join(dir, fileName);
}

export function getMediaThumbnailPath(filePath: string): string {
  return getMediaDerivativePath(filePath, 'thumbnail');
}

export function getMediaCoverPath(filePath: string): string {
  return getMediaDerivativePath(filePath, 'cover');
}

export function getMediaPreviewPath(filePath: string): string {
  return getMediaDerivativePath(filePath, 'preview');
}

/** The file itself can't be shown, now or later. Any other failure is worth trying again. */
class UnreadableMediaError extends Error {}

// Left in place of a picture that can't be made, so it isn't tried again at every visit. Shorter
// than any picture, and not empty: a full disk or a crash leaves an empty file behind too.
const UNREADABLE = 'none';
const MAX_BROKEN_BYTES = 8; // FFmpeg can leave a WebP header with no picture in it.

type DerivativeState = 'ready' | 'unreadable' | 'missing';

async function derivativeState(target: string): Promise<DerivativeState> {
  const size = await stat(target).then(
    (info) => info.size,
    () => 0,
  );
  if (size > MAX_BROKEN_BYTES) return 'ready';
  return size === UNREADABLE.length ? 'unreadable' : 'missing';
}

/** Makes the pictures in `targets`, or remembers that this file can't have them. */
async function writeDerivatives(targets: string[], write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    if (!(error instanceof UnreadableMediaError)) throw error;
    for (const target of targets)
      if ((await derivativeState(target)) !== 'ready') await writeFile(target, UNREADABLE);
  }
}

/** The path of a derivative, made now when missing; null when this file can't have one. */
async function ensureDerivative(target: string, make: () => Promise<void>): Promise<string | null> {
  const found = await derivativeState(target);
  if (found !== 'missing') return found === 'ready' ? target : null;
  await acquirePreviewSlot();
  try {
    await make();
    return (await derivativeState(target)) === 'unreadable' ? null : target;
  } finally {
    releasePreviewSlot();
  }
}

/** The WebP the viewer shows for an image browsers can't display; null for every other type. */
export async function ensureMediaPreview(
  storagePath: string,
  mimeType: string,
): Promise<string | null> {
  if (!needsBrowserPreview(mimeType)) return null;
  return ensureDerivative(getMediaPreviewPath(storagePath), () =>
    isHeif(mimeType) ? createHeifPreviews(storagePath) : createImagePreview(storagePath),
  );
}

export async function ensureMediaThumbnail(
  storagePath: string,
  mimeType: string,
): Promise<string | null> {
  if (
    mimeType !== 'application/pdf' &&
    !shouldGenerateImageThumbnail(mimeType) &&
    !shouldGenerateVideoThumbnail(mimeType)
  ) {
    return null;
  }
  const thumbPath = getMediaThumbnailPath(storagePath);
  return ensureDerivative(thumbPath, () =>
    createThumbnailForMedia(storagePath, mimeType, thumbPath),
  );
}

export async function ensureMediaCover(
  storagePath: string,
  mimeType: string,
): Promise<string | null> {
  if (!shouldGenerateVideoThumbnail(mimeType)) return null;
  return ensureDerivative(getMediaCoverPath(storagePath), () => createVideoPreviews(storagePath));
}

const DERIVATIVES = Object.keys(MEDIA_DERIVATIVE_DIRS) as MediaDerivative[];

/** Removes everything made from a file (thumbnail, poster, preview, playable copy). */
export async function deleteMediaDerivatives(filePath: string): Promise<void> {
  await Promise.all(
    DERIVATIVES.map((kind) => rm(getMediaDerivativePath(filePath, kind), { force: true })),
  );
}

export async function deleteMediaFiles(filePath?: string | null): Promise<void> {
  if (!filePath) return;
  await Promise.all([rm(filePath, { force: true }), deleteMediaDerivatives(filePath)]);

  const mediaDir = path.dirname(filePath);
  const userDir = path.dirname(mediaDir);
  const baseDir = path.resolve(await getMediaStorageDir());

  const removeIfEmpty = async (dir: string) => {
    try {
      const entries = await readdir(dir);
      if (entries.length === 0) {
        await rmdir(dir);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  };

  for (const kind of DERIVATIVES)
    await removeIfEmpty(path.join(mediaDir, MEDIA_DERIVATIVE_DIRS[kind]));
  const mediaRemoved = await removeIfEmpty(mediaDir);
  if (mediaRemoved) {
    const resolvedUserDir = path.resolve(userDir);
    if (resolvedUserDir.startsWith(baseDir)) {
      await removeIfEmpty(resolvedUserDir);
    }
  }
}

const MAX_IMAGE_BYTES = 100 * 1024 * 1024; // 100 MB
// What Sharp says when the computer is the problem, not the picture.
const SHARP_TEMPORARY = /memory|input\/output error|too many open files|stale file/i;

/** Runs Sharp on a stored picture. `read` writes nothing, so a failure is the picture's own. */
async function readOriginal(sourcePath: string, read: () => Promise<Buffer>): Promise<Buffer> {
  try {
    return await read();
  } catch (error) {
    // Storage that is gone or locked must not count against the picture.
    await (await open(sourcePath, 'r')).close();
    const { message } = error as Error;
    if (SHARP_TEMPORARY.test(message)) throw error;
    throw new UnreadableMediaError(message, { cause: error });
  }
}

async function writeImageThumbnail(sourcePath: string, targetPath: string): Promise<void> {
  const sharp = await getSharpFactory();
  const thumbnail = await readOriginal(sourcePath, async () => {
    // Phones write JPEGs that libjpeg only warns about (Samsung panoramas: "Invalid SOS parameters").
    // Size is bounded by Sharp's input pixel limit, which a 16,000 px wide panorama stays well under.
    const image = sharp(sourcePath, { failOn: 'error' });
    const metadata = await image.metadata();
    if (metadata.size && metadata.size > MAX_IMAGE_BYTES) {
      throw new Error('Image file too large for thumbnail generation');
    }
    // Phones store portrait photos sideways with a rotation tag, which the WebP doesn't keep.
    return image
      .autoOrient()
      .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover' })
      .toFormat('webp')
      .toBuffer();
  });
  await writeFile(targetPath, thumbnail);
}

async function createImageThumbnail(sourcePath: string, targetPath: string): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeDerivatives([targetPath], () => writeImageThumbnail(sourcePath, targetPath));
}

const VIDEO_THUMB_TIMEOUT_MS = 45_000;
// FFmpeg's exit codes for a file it can't make sense of: invalid data, and nothing but errors while
// decoding. A full disk, a missing file or a killed process ends in another way.
const FFMPEG_UNREADABLE_CODES = [183, 69];
const FFMPEG_NO_PICTURE = 'matches no streams';
const FFMPEG_TEMPORARY = /no space left|input\/output error|cannot allocate memory/i;

function isUnreadable(code: number | null, message: string): boolean {
  if (FFMPEG_TEMPORARY.test(message)) return false;
  return FFMPEG_UNREADABLE_CODES.includes(code ?? 0) || message.includes(FFMPEG_NO_PICTURE);
}
let cachedFfmpegBinaryPath: string | null | undefined;

async function fileExists(candidatePath: string): Promise<boolean> {
  try {
    await stat(candidatePath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveFfmpegBinaryPath(): Promise<string | null> {
  if (cachedFfmpegBinaryPath !== undefined) {
    return cachedFfmpegBinaryPath;
  }

  // Production builds use a system executable or the path configured by the operator.
  const localModuleBinary =
    process.env.NODE_ENV !== 'production'
      ? path.join(
          /*turbopackIgnore: true*/ process.cwd(),
          'node_modules',
          'ffmpeg-static',
          process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
        )
      : undefined;
  const candidates = [
    process.env.FFMPEG_PATH,
    process.env.FFMPEG_BIN,
    localModuleBinary,
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      cachedFfmpegBinaryPath = candidate;
      return candidate;
    }
  }

  cachedFfmpegBinaryPath = null;
  return null;
}

async function runFfmpeg(args: string[], _context: string): Promise<void> {
  const resolvedFfmpegPath = await resolveFfmpegBinaryPath();
  if (!resolvedFfmpegPath) {
    throw new Error('ffmpeg binary is not available; set FFMPEG_PATH or install ffmpeg');
  }

  return new Promise((resolve, reject) => {
    let stderr = '';
    const proc = spawn(resolvedFfmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    proc.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + chunk.toString()).slice(-4096);
    });

    const timeout = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg timed out while generating thumbnail'));
    }, VIDEO_THUMB_TIMEOUT_MS);

    proc.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });

    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        // Seeking past the last frame can exit successfully with only a WebP header.
        // Treat that as a failed extraction so the caller tries the first frame.
        void stat(args.at(-1)!)
          .catch(() => null)
          .then((info) => {
            if (info && info.size > MAX_BROKEN_BYTES) resolve();
            else reject(new UnreadableMediaError('ffmpeg produced no preview frame'));
          });
        return;
      }
      const message = stderr.trim();
      const tail = message ? `: ${message.slice(-400)}` : '';
      const failure = `ffmpeg exited with code ${code}${tail}`;
      reject(isUnreadable(code, message) ? new UnreadableMediaError(failure) : new Error(failure));
    });
  });
}

// Coalesce upload-background work and on-demand thumbnail/cover/preview requests. On globalThis
// because the worker and the routes load this module separately, and two runs for one file would
// overwrite each other's temporary picture.
const runtime = globalThis as typeof globalThis & { pixbPreviewJobs?: Map<string, Promise<void>> };
const previewJobs = (runtime.pixbPreviewJobs ??= new Map());
const VIDEO_FRAME_EDGE = 2560;
// Square pixels preserve anamorphic display proportions before Sharp crops.
// Bound both dimensions of the intermediate image, including rotated videos.
const VIDEO_FRAME_FILTER = `scale=w='max(1,min(iw*sar,min(${VIDEO_FRAME_EDGE},${VIDEO_FRAME_EDGE}*dar)))':h='max(1,min(ih,min(${VIDEO_FRAME_EDGE},${VIDEO_FRAME_EDGE}/dar)))',setsar=1`;

const PROBE_TIMEOUT_MS = 15_000;

/**
 * Runs the ffprobe beside ffmpeg on one local file and returns what it printed; null when there
 * is no ffprobe (e.g. ffmpeg-static in development), it fails, or it takes too long.
 */
export async function runFfprobe(sourcePath: string, args: string[]): Promise<string | null> {
  const ffmpeg = await resolveFfmpegBinaryPath();
  if (!ffmpeg) return null;
  const ffprobe = path.join(path.dirname(ffmpeg), `ffprobe${path.extname(ffmpeg)}`);
  if (!(await fileExists(ffprobe))) return null;
  return new Promise((resolve) => {
    let stdout = '';
    const proc = spawn(
      ffprobe,
      ['-v', 'error', '-protocol_whitelist', 'file', ...args, sourcePath],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    proc.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = (stdout + chunk.toString()).slice(0, 16_384);
    });
    const timeout = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(null);
    }, PROBE_TIMEOUT_MS);
    proc.on('error', () => {
      clearTimeout(timeout);
      resolve(null);
    });
    proc.on('close', (code) => {
      clearTimeout(timeout);
      resolve(code === 0 ? stdout.trim() || null : null);
    });
  });
}

/** The filters that make the first video stream's frames SDR; null when they are, or if unknown. */
async function probeSdrFilter(sourcePath: string): Promise<string | null> {
  const output = await runFfprobe(sourcePath, [
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=color_transfer:stream_side_data=dv_profile',
    '-of',
    'json',
  ]);
  if (!output) return null;
  const { streams } = JSON.parse(output) as { streams?: VideoColor[] };
  return streams?.[0] ? toSdrFilter(streams[0]) : null;
}

async function writeVideoPreviews(sourcePath: string): Promise<void> {
  const thumbPath = getMediaThumbnailPath(sourcePath);
  const coverPath = getMediaCoverPath(sourcePath);
  await mkdir(path.dirname(thumbPath), { recursive: true });
  await mkdir(path.dirname(coverPath), { recursive: true });
  // Named after its video: a server that died here left its frame behind, and this run replaces it.
  const framePath = path.join(path.dirname(coverPath), `.frame-${path.parse(coverPath).name}.png`);
  const toSdr = await probeSdrFilter(sourcePath);
  const extract = (timestamp: string, filter: string) =>
    runFfmpeg(
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-protocol_whitelist',
        'file',
        '-ss',
        timestamp,
        '-i',
        sourcePath,
        '-map',
        '0:v:0',
        '-an',
        '-sn',
        '-dn',
        '-frames:v',
        '1',
        '-vf',
        filter,
        '-c:v',
        'png',
        framePath,
      ],
      'video-frame',
    );
  // Seeking beyond a short clip can succeed without producing a frame, so the first frame is the
  // fallback. An FFmpeg without zimg (an operator's own binary) still gets an untonemapped poster.
  const filters = toSdr
    ? [`${VIDEO_FRAME_FILTER},${toSdr}`, VIDEO_FRAME_FILTER]
    : [VIDEO_FRAME_FILTER];
  const attempts = filters.flatMap((filter) =>
    ['00:00:01.000', '00:00:00.000'].map((timestamp) => ({ timestamp, filter })),
  );
  let temporary: unknown;
  try {
    for (const [index, { timestamp, filter }] of attempts.entries()) {
      try {
        await extract(timestamp, filter);
        break;
      } catch (error) {
        await rm(framePath, { force: true });
        if (!(error instanceof UnreadableMediaError)) temporary = error;
        if (index === attempts.length - 1) throw temporary ?? error;
      }
    }
    const sharp = await getSharpFactory();
    await sharp(framePath)
      .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover', position: 'centre' })
      .toFormat('webp', { quality: 70 })
      .toFile(thumbPath);
    await sharp(framePath)
      .resize(COVER_EDGE, COVER_EDGE, { fit: 'inside', withoutEnlargement: true })
      .toFormat('webp', { quality: 80 })
      .toFile(coverPath);
  } finally {
    await rm(framePath, { force: true });
  }
}

async function coalescePreviewJob(sourcePath: string, write: () => Promise<void>): Promise<void> {
  const key = path.resolve(sourcePath);
  const existing = previewJobs.get(key);
  if (existing) return existing;
  const job = write();
  previewJobs.set(key, job);
  try {
    await job;
  } finally {
    previewJobs.delete(key);
  }
}

async function createVideoPreviews(sourcePath: string): Promise<void> {
  const targets = [getMediaThumbnailPath(sourcePath), getMediaCoverPath(sourcePath)];
  return coalescePreviewJob(sourcePath, () =>
    writeDerivatives(targets, () => writeVideoPreviews(sourcePath)),
  );
}

/**
 * Decoder swap point for images Sharp can't read (HEIF needs HEVC, BMP has no loader). FFmpeg joins
 * tile grids and applies the container's rotation, mirror and crop; `use` gets the PNG, which is
 * always removed afterwards. A different backend (e.g. libvips with libde265) only changes this.
 * No `-vf` here: FFmpeg joins grids in its own complex filtergraph and refuses a simple filter on
 * the same output. Size stays bounded by Sharp, which resizes the frame right after.
 */
async function decodeToRaster(
  sourcePath: string,
  workDir: string,
  use: (rasterPath: string) => Promise<void>,
): Promise<void> {
  // Named after its image, like a video's frame: a leftover from a crash is replaced.
  const rasterPath = path.join(workDir, `.raster-${path.parse(sourcePath).name}.png`);
  try {
    await runFfmpeg(
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-protocol_whitelist',
        'file',
        '-i',
        sourcePath,
        '-an',
        '-sn',
        '-dn',
        '-frames:v',
        '1',
        '-c:v',
        'png',
        rasterPath,
      ],
      'image-decode',
    );
    await use(rasterPath);
  } finally {
    await rm(rasterPath, { force: true });
  }
}

const toPreview = (image: Sharp) =>
  image
    .resize(PREVIEW_EDGE, PREVIEW_EDGE, { fit: 'inside', withoutEnlargement: true })
    .toFormat('webp', { quality: 82 });

/** The preview of an image Sharp reads itself (TIFF): its first page, upright. */
async function createImagePreview(sourcePath: string): Promise<void> {
  const sharp = await getSharpFactory();
  const previewPath = getMediaPreviewPath(sourcePath);
  await mkdir(path.dirname(previewPath), { recursive: true });
  const write = async () => {
    const image = toPreview(sharp(sourcePath, { failOn: 'error' }).autoOrient());
    await writeFile(previewPath, await readOriginal(sourcePath, () => image.toBuffer()));
  };
  return coalescePreviewJob(sourcePath, () => writeDerivatives([previewPath], write));
}

// One decode makes the grid thumbnail and, for an image browsers can't display, the viewer's preview.
async function writeDecodedPreviews(
  sourcePath: string,
  thumbPath: string,
  previewPath: string | null,
): Promise<void> {
  await mkdir(path.dirname(thumbPath), { recursive: true });
  if (previewPath) await mkdir(path.dirname(previewPath), { recursive: true });
  await decodeToRaster(sourcePath, path.dirname(previewPath ?? thumbPath), async (raster) => {
    const sharp = await getSharpFactory();
    await sharp(raster)
      .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover', position: 'centre' })
      .toFormat('webp', { quality: 70 })
      .toFile(thumbPath);
    if (previewPath) await toPreview(sharp(raster)).toFile(previewPath);
  });
}

async function createHeifPreviews(sourcePath: string): Promise<void> {
  const thumbPath = getMediaThumbnailPath(sourcePath);
  const previewPath = getMediaPreviewPath(sourcePath);
  return coalescePreviewJob(sourcePath, () =>
    writeDerivatives([thumbPath, previewPath], () =>
      writeDecodedPreviews(sourcePath, thumbPath, previewPath),
    ),
  );
}

async function createBmpThumbnail(sourcePath: string, thumbPath: string): Promise<void> {
  return coalescePreviewJob(sourcePath, () =>
    writeDerivatives([thumbPath], () => writeDecodedPreviews(sourcePath, thumbPath, null)),
  );
}

function shouldGenerateImageThumbnail(mimeType: string): boolean {
  return IMAGE_TYPES.includes(mimeType) || mimeType.startsWith('image/');
}

function shouldGenerateVideoThumbnail(mimeType: string): boolean {
  return mimeType.startsWith('video/');
}

async function writePdfThumbnail(sourcePath: string, targetPath: string): Promise<void> {
  const page = await renderPdfPage(sourcePath, { width: 440, maxHeight: 4000 });
  await mkdir(path.dirname(targetPath), { recursive: true });
  if (!page) throw new UnreadableMediaError('PDF page cannot be drawn');
  const { width, height, data } = page;
  const sharp = await getSharpFactory();
  // Upright pages are all cut to one shape, keeping the top; slides and square pages stay whole.
  const upright = height > width * 1.2;
  const image = await sharp(data, { raw: { width, height, channels: 4 } })
    .removeAlpha()
    .resize(upright ? { ...PDF_THUMB, position: 'top' } : { width: PDF_THUMB.width })
    .webp({ quality: 80 })
    .toBuffer();
  await writeFile(targetPath, image);
}

async function createThumbnailForMedia(
  storagePath: string,
  mimeType: string,
  thumbPath: string,
): Promise<void> {
  if (mimeType === 'application/pdf') {
    await coalescePreviewJob(storagePath, () =>
      writeDerivatives([thumbPath], () => writePdfThumbnail(storagePath, thumbPath)),
    );
    return;
  }
  if (isBmp(mimeType)) {
    await createBmpThumbnail(storagePath, thumbPath);
    return;
  }
  if (isHeif(mimeType)) {
    await createHeifPreviews(storagePath);
    return;
  }
  if (shouldGenerateImageThumbnail(mimeType)) {
    await createImageThumbnail(storagePath, thumbPath);
    return;
  }
  await createVideoPreviews(storagePath);
}

export type StoredMediaFile = {
  path: string;
  size: number;
  mimeType: string;
  filename: string;
  extension: string;
};

async function moveFile(sourcePath: string, destinationPath: string): Promise<void> {
  try {
    await rename(sourcePath, destinationPath);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== 'EXDEV') throw error;
    await copyFile(sourcePath, destinationPath);
    await unlink(sourcePath);
  }
}

/** Deleting someone's last file removes their empty folder, maybe just before this move. */
async function moveIntoFolder(sourcePath: string, destinationPath: string): Promise<void> {
  try {
    await moveFile(sourcePath, destinationPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await mkdir(path.dirname(destinationPath), { recursive: true });
    await moveFile(sourcePath, destinationPath);
  }
}

export async function storeMediaFileFromPath(
  sourcePath: string,
  filename: string,
  mimeType: string,
  userId: bigint,
): Promise<StoredMediaFile> {
  const rawName = safeFilename(filename || 'upload');
  const declaredMimeType = mimeType || 'application/octet-stream';
  const extension = resolveExtension(rawName, declaredMimeType);
  const storagePath = await buildStoragePath(userId, randomName(), extension);

  await mkdir(path.dirname(storagePath), { recursive: true });
  let stats, resolvedMimeType: string;
  try {
    resolvedMimeType = await validateMagicBytes(sourcePath, declaredMimeType);
    await moveIntoFolder(sourcePath, storagePath);
    stats = await stat(storagePath);
  } catch (error) {
    await Promise.resolve(rm(storagePath, { force: true })).catch(() => undefined);
    throw error;
  }
  const finalName = rawName || `upload${extension}`;

  return {
    path: storagePath,
    size: stats.size,
    mimeType: resolvedMimeType,
    filename: finalName,
    extension,
  };
}

export async function generateMediaPreview(storagePath: string, mimeType: string): Promise<void> {
  // Preview failure is non-fatal after original-file finalization.
  await assertStorageCapacity(path.dirname(storagePath));
  if (shouldGenerateVideoThumbnail(mimeType)) {
    await createVideoPreviews(storagePath);
    return;
  }

  if (shouldGenerateImageThumbnail(mimeType) || mimeType === 'application/pdf') {
    const thumbPath = getMediaThumbnailPath(storagePath);
    await createThumbnailForMedia(storagePath, mimeType, thumbPath);
  }
}

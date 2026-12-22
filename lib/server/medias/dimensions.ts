import { runFfprobe } from '@/lib/server/medias/storage';

// How big a photo or video looks when shown: its width and height after rotation (EXIF
// orientation, HEIF `irot`, a video's display matrix) and, for video, non-square pixels. Read
// from headers only, never by decoding. Anything unreadable means "unknown", never an error.

export type MediaSize = { width: number; height: number };

// PostgreSQL integer columns; anything beyond is a damaged header, not a picture.
const MAX_SIDE = 2_147_483_647;

function size(width: unknown, height: unknown): MediaSize | null {
  return Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    (width as number) > 0 &&
    (height as number) > 0 &&
    (width as number) <= MAX_SIDE &&
    (height as number) <= MAX_SIDE
    ? { width: width as number, height: height as number }
    : null;
}

type VideoStream = {
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  side_data_list?: { rotation?: number }[];
};

/** A video stream's displayed size: stretched by its pixel aspect, then turned by its rotation. */
export function videoDisplaySize(stream: VideoStream): MediaSize | null {
  const coded = size(stream.width, stream.height);
  if (!coded) return null;
  // "0:1" and "N/A" mean unknown, which players treat as square pixels.
  const [num, den] = (stream.sample_aspect_ratio ?? '').split(':').map(Number);
  const width = num > 0 && den > 0 ? Math.round((coded.width * num) / den) : coded.width;
  const rotation = stream.side_data_list?.find((data) => data.rotation !== undefined)?.rotation;
  const turned = Math.abs(Math.round(rotation ?? 0)) % 180 === 90;
  return size(turned ? coded.height : width, turned ? width : coded.height);
}

async function photoSize(sourcePath: string): Promise<MediaSize | null> {
  // Sharp reads sizes from headers, HEIC tile grids and rotation included; `autoOrient` is the
  // size once EXIF orientation is applied.
  const sharp = (await import('sharp')).default;
  const metadata = await sharp(sourcePath).metadata();
  return size(metadata.autoOrient?.width, metadata.autoOrient?.height);
}

async function videoSize(sourcePath: string): Promise<MediaSize | null> {
  const output = await runFfprobe(sourcePath, [
    '-select_streams',
    'V:0',
    '-show_entries',
    'stream=width,height,sample_aspect_ratio:stream_side_data=rotation',
    '-of',
    'json',
  ]);
  if (!output) return null;
  const parsed = JSON.parse(output) as { streams?: VideoStream[] };
  return parsed.streams?.[0] ? videoDisplaySize(parsed.streams[0]) : null;
}

/** The displayed size of a photo or video; null when unknown or not visual media. */
export async function readMediaSize(
  sourcePath: string,
  mimeType: string,
): Promise<MediaSize | null> {
  try {
    if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml')
      return await photoSize(sourcePath);
    if (mimeType.startsWith('video/')) return await videoSize(sourcePath);
  } catch {
    // Damaged or unusual headers never block an upload or maintenance.
  }
  return null;
}

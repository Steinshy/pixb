import { open } from 'fs/promises';
import { plausibleDate } from '@/lib/utils/plausibleDate';
import { bytesOf, readExifBlock, readExifTags, type ReadBytes } from '@/lib/server/medias/exif';
import { readVideoTags } from '@/lib/server/medias/videoTags';

// When a photo or video was taken, from the file's own metadata. Any parse problem means "no
// date": the file is then placed by its upload time, never rejected.

// The widest time zone offset: dates this close can be the same moment written in two zones.
const ZONE_SPREAD_MS = 14 * 60 * 60 * 1000;

/** The date another photo service has for a file, sent as UTC ISO 8601; null when unusable. */
export function parseServiceDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return null;
  const date = plausibleDate(Date.parse(value));
  // Date.parse turns 31 February into 2 March; such a date was never real.
  return date?.toISOString().slice(0, 19) === value.slice(0, 19) ? date : null;
}

/**
 * The file's own date, unless the service it comes from has one that is further away than time
 * zones explain: then someone corrected it there.
 */
export function chooseCaptureDate(own: Date | null, service?: Date | null): Date | null {
  if (!own || !service) return own ?? service ?? null;
  return Math.abs(own.getTime() - service.getTime()) <= ZONE_SPREAD_MS ? own : service;
}

/**
 * EXIF "YYYY:MM:DD HH:MM:SS" plus its optional "+HH:MM" offset. Without an offset the camera's
 * wall-clock time is kept as if it were UTC, so photos from one camera still sort correctly.
 */
export function exifDateToDate(value: string, offset?: string | null): Date | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim());
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59)
    return null;
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  const zone = offset ? /^([+-])(\d{2}):?(\d{2})$/.exec(offset.trim()) : null;
  const shift = zone ? (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) : 0;
  return plausibleDate(local - shift * 60_000);
}

/** DateTimeOriginal (else DateTimeDigitized) of an EXIF block or a TIFF file. */
async function dateFromTiff(read: ReadBytes): Promise<Date | null> {
  const exif = await readExifTags(read);
  if (!exif) return null;
  const { tags, ascii } = exif;
  const original = await ascii(tags, 0x9003);
  if (original) return exifDateToDate(original, await ascii(tags, 0x9011));
  const digitized = await ascii(tags, 0x9004);
  return digitized ? exifDateToDate(digitized, await ascii(tags, 0x9012)) : null;
}

export const dateFromExif = (exif: Buffer) => dateFromTiff(bytesOf(exif));

async function tiffDate(sourcePath: string): Promise<Date | null> {
  const file = await open(sourcePath, 'r');
  try {
    return await dateFromTiff(async (at, length) => {
      const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, at);
      return buffer.subarray(0, bytesRead);
    });
  } finally {
    await file.close();
  }
}

/** QuickTime/MP4 tags as ffprobe prints them: Apple's local date with offset, else creation_time. */
export function videoDateFromTags(tags: Record<string, string | undefined>): Date | null {
  const normalize = (value: string) =>
    value
      .trim()
      .replace(/(\.\d{3})\d+/, '$1')
      .replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  for (const key of ['com.apple.quicktime.creationdate', 'creation_time']) {
    const value = tags[key];
    if (!value) continue;
    const date = plausibleDate(Date.parse(normalize(value)));
    if (date) return date;
  }
  return null;
}

/** When the photo or video was taken; null when the file has no usable date (or isn't media). */
export async function readCaptureDate(sourcePath: string, mimeType: string): Promise<Date | null> {
  try {
    // Sharp gives no EXIF block for a TIFF.
    if (mimeType === 'image/tiff') return await tiffDate(sourcePath);
    if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml') {
      const exif = await readExifBlock(sourcePath, mimeType);
      return exif && (await dateFromExif(exif));
    }
    if (mimeType.startsWith('video/')) return videoDateFromTags(await readVideoTags(sourcePath));
  } catch {
    // Damaged or unusual metadata never blocks an upload or maintenance.
  }
  return null;
}

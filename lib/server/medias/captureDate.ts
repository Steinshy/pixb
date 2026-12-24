import { open } from 'fs/promises';
import { needsBrowserPreview } from '@/lib/utils/mimeTypes';
import { runFfprobe } from '@/lib/server/medias/storage';

// When a photo or video was taken, from the file's own metadata. Any parse problem means "no
// date": the file is then placed by its upload time, never rejected.

const HEIF_META_BYTES = 1024 * 1024;
const EXIF_MAX_BYTES = 256 * 1024;
const EARLIEST = Date.UTC(1900, 0, 1);
const LATEST_AHEAD_MS = 24 * 60 * 60 * 1000;
// QuickTime's and Unix's zero dates mean "never set", not a real capture.
const UNSET_DATES = new Set([Date.UTC(1904, 0, 1), 0]);
// The widest time zone offset: dates this close can be the same moment written in two zones.
const ZONE_SPREAD_MS = 14 * 60 * 60 * 1000;

function plausible(time: number): Date | null {
  if (!Number.isFinite(time) || UNSET_DATES.has(time)) return null;
  if (time < EARLIEST || time > Date.now() + LATEST_AHEAD_MS) return null;
  return new Date(time);
}

/** The date another photo service has for a file, sent as UTC ISO 8601; null when unusable. */
export function parseServiceDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return null;
  const date = plausible(Date.parse(value));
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
  return plausible(local - shift * 60_000);
}

/** DateTimeOriginal (else DateTimeDigitized) from a TIFF-structured EXIF block. */
export function dateFromExif(exif: Buffer): Date | null {
  // Sharp and HEIF Exif items may prefix the TIFF header with "Exif\0\0".
  const start = exif.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? 6 : 0;
  const tiff = exif.subarray(start);
  if (tiff.length < 8) return null;
  const order = tiff.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const little = order === 'II';
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  if (u16(2) !== 42) return null;

  const readIfd = (offset: number) => {
    const tags = new Map<number, { type: number; count: number; at: number }>();
    if (offset + 2 > tiff.length) return tags;
    const count = u16(offset);
    for (let i = 0; i < count; i++) {
      const entry = offset + 2 + i * 12;
      if (entry + 12 > tiff.length) break;
      const type = u16(entry + 2);
      const n = u32(entry + 4);
      // ASCII values over four bytes are stored at an offset; shorter ones inline.
      tags.set(u16(entry), {
        type,
        count: n,
        at: type === 2 && n > 4 ? u32(entry + 8) : entry + 8,
      });
    }
    return tags;
  };
  const ascii = (tags: ReturnType<typeof readIfd>, tag: number) => {
    const entry = tags.get(tag);
    if (!entry || entry.type !== 2 || entry.at + entry.count > tiff.length) return null;
    return tiff.toString('latin1', entry.at, entry.at + entry.count).replace(/\0.*$/s, '');
  };

  const ifd0 = readIfd(u32(4));
  const exifPointer = ifd0.get(0x8769);
  if (!exifPointer) return null;
  const exifIfd = readIfd(u32(exifPointer.at));
  const original = ascii(exifIfd, 0x9003);
  if (original) return exifDateToDate(original, ascii(exifIfd, 0x9011));
  const digitized = ascii(exifIfd, 0x9004);
  return digitized ? exifDateToDate(digitized, ascii(exifIfd, 0x9012)) : null;
}

type Box = { type: string; body: number; end: number };
function boxes(b: Buffer, start: number, end: number): Box[] {
  const out: Box[] = [];
  for (let p = start; p + 8 <= end;) {
    let size = b.readUInt32BE(p);
    let header = 8;
    if (size === 1) {
      if (p + 16 > end) break;
      size = Number(b.readBigUInt64BE(p + 8));
      header = 16;
    } else if (size === 0) size = end - p;
    if (size < header || p + size > end) break;
    out.push({ type: b.toString('latin1', p + 4, p + 8), body: p + header, end: p + size });
    p += size;
  }
  return out;
}

/** File offset and length of a HEIF file's Exif item, read from its `meta` box. */
export function findHeifExif(head: Buffer): { offset: number; length: number } | null {
  const meta = boxes(head, 0, head.length).find((box) => box.type === 'meta');
  if (!meta) return null;
  const children = boxes(head, meta.body + 4, meta.end);
  const iinf = children.find((box) => box.type === 'iinf');
  const iloc = children.find((box) => box.type === 'iloc');
  if (!iinf || !iloc) return null;

  let exifId: number | null = null;
  const iinfVersion = head[iinf.body];
  for (const infe of boxes(head, iinf.body + 4 + (iinfVersion === 0 ? 2 : 4), iinf.end)) {
    const version = head[infe.body];
    if (infe.type !== 'infe' || version < 2) continue;
    const id = version === 2 ? head.readUInt16BE(infe.body + 4) : head.readUInt32BE(infe.body + 4);
    const typeAt = infe.body + 4 + (version === 2 ? 2 : 4) + 2;
    if (head.toString('latin1', typeAt, typeAt + 4) === 'Exif') exifId = id;
  }
  if (exifId === null) return null;

  const version = head[iloc.body];
  const sizes = head.readUInt16BE(iloc.body + 4);
  const [offsetSize, lengthSize, baseSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15];
  const indexSize = version >= 1 ? sizes & 15 : 0;
  const read = (at: number, size: number) =>
    size === 0 ? 0 : size === 4 ? head.readUInt32BE(at) : Number(head.readBigUInt64BE(at));
  let p = iloc.body + 6;
  const count = version < 2 ? head.readUInt16BE(p) : head.readUInt32BE(p);
  p += version < 2 ? 2 : 4;
  for (let i = 0; i < count && p < iloc.end; i++) {
    const id = version < 2 ? head.readUInt16BE(p) : head.readUInt32BE(p);
    p += version < 2 ? 2 : 4;
    const method = version >= 1 ? head.readUInt16BE(p) & 15 : 0;
    p += version >= 1 ? 2 : 0;
    p += 2; // data_reference_index
    const base = read(p, baseSize);
    p += baseSize;
    const extents = head.readUInt16BE(p);
    p += 2;
    const first = { offset: 0, length: 0 };
    for (let e = 0; e < extents; e++) {
      p += indexSize;
      const offset = read(p, offsetSize);
      const length = read(p + offsetSize, lengthSize);
      p += offsetSize + lengthSize;
      if (e === 0) Object.assign(first, { offset: base + offset, length });
    }
    // Only items stored in the file itself (construction method 0) can be read directly.
    if (id === exifId) return method === 0 && first.length > 4 ? first : null;
  }
  return null;
}

async function heifExifDate(sourcePath: string): Promise<Date | null> {
  const file = await open(sourcePath, 'r');
  try {
    const head = Buffer.alloc(HEIF_META_BYTES);
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    const item = findHeifExif(head.subarray(0, bytesRead));
    if (!item) return null;
    const data = Buffer.alloc(Math.min(item.length, EXIF_MAX_BYTES));
    const { bytesRead: exifBytes } = await file.read(data, 0, data.length, item.offset);
    // The item starts with the offset of the TIFF header within the rest of it.
    const tiffStart = 4 + data.readUInt32BE(0);
    return tiffStart < exifBytes ? dateFromExif(data.subarray(tiffStart, exifBytes)) : null;
  } finally {
    await file.close();
  }
}

async function photoExifDate(sourcePath: string): Promise<Date | null> {
  // Sharp reads the EXIF block of JPEG, PNG, WebP, TIFF and AVIF without decoding the image.
  const sharp = (await import('sharp')).default;
  const { exif } = await sharp(sourcePath).metadata();
  return exif ? dateFromExif(exif) : null;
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
    const date = plausible(Date.parse(normalize(value)));
    if (date) return date;
  }
  return null;
}

async function videoDate(sourcePath: string): Promise<Date | null> {
  const output = await runFfprobe(sourcePath, [
    '-show_entries',
    'format_tags=com.apple.quicktime.creationdate,creation_time',
    '-of',
    'json',
  ]);
  if (!output) return null;
  const parsed = JSON.parse(output) as { format?: { tags?: Record<string, string> } };
  return videoDateFromTags(parsed.format?.tags ?? {});
}

/** When the photo or video was taken; null when the file has no usable date (or isn't media). */
export async function readCaptureDate(sourcePath: string, mimeType: string): Promise<Date | null> {
  try {
    if (needsBrowserPreview(mimeType)) return await heifExifDate(sourcePath);
    if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml')
      return await photoExifDate(sourcePath);
    if (mimeType.startsWith('video/')) return await videoDate(sourcePath);
  } catch {
    // Damaged or unusual metadata never blocks an upload or maintenance.
  }
  return null;
}

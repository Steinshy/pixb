import { open } from 'fs/promises';
import { isHeif } from '@/lib/utils/mimeTypes';
import { plausibleDate } from '@/lib/utils/plausibleDate';
import { runFfprobe } from '@/lib/server/medias/storage';

// When a photo or video was taken, from the file's own metadata. Any parse problem means "no
// date": the file is then placed by its upload time, never rejected.

const HEIF_META_BYTES = 1024 * 1024;
const EXIF_MAX_BYTES = 256 * 1024;
const IFD_MAX_ENTRIES = 1000;
// "YYYY:MM:DD HH:MM:SS" takes 20 bytes, an offset 7.
const EXIF_DATE_BYTES = 64;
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

/** Bytes at a place in a file or a buffer; fewer when it ends there. */
type ReadBytes = (at: number, length: number) => Promise<Buffer>;

/**
 * DateTimeOriginal (else DateTimeDigitized) from an EXIF block or a TIFF file, which are built the
 * same way. Every offset and count comes from the file, so each read is small whatever they say.
 */
async function dateFromTiff(read: ReadBytes): Promise<Date | null> {
  const header = await read(0, 8);
  const order = header.toString('latin1', 0, 2);
  if (header.length < 8 || (order !== 'II' && order !== 'MM')) return null;
  const little = order === 'II';
  const u16 = (b: Buffer, at: number) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (b: Buffer, at: number) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  // Not 43, a BigTIFF: its offsets are written differently.
  if (u16(header, 2) !== 42) return null;

  const readIfd = async (offset: number) => {
    const tags = new Map<number, { type: number; count: number; value: Buffer }>();
    const size = await read(offset, 2);
    if (size.length < 2) return tags;
    const entries = await read(offset + 2, Math.min(u16(size, 0), IFD_MAX_ENTRIES) * 12);
    for (let at = 0; at + 12 <= entries.length; at += 12)
      tags.set(u16(entries, at), {
        type: u16(entries, at + 2),
        count: u32(entries, at + 4),
        value: entries.subarray(at + 8, at + 12),
      });
    return tags;
  };
  const ascii = async (tags: Awaited<ReturnType<typeof readIfd>>, tag: number) => {
    const entry = tags.get(tag);
    if (entry?.type !== 2) return null;
    const length = Math.min(entry.count, EXIF_DATE_BYTES);
    // Values over four bytes are stored at an offset; shorter ones inline.
    const text = length > 4 ? await read(u32(entry.value, 0), length) : entry.value;
    return text.length < length ? null : text.toString('latin1', 0, length).replace(/\0.*$/s, '');
  };

  const exifPointer = (await readIfd(u32(header, 4))).get(0x8769);
  if (!exifPointer) return null;
  const exifIfd = await readIfd(u32(exifPointer.value, 0));
  const original = await ascii(exifIfd, 0x9003);
  if (original) return exifDateToDate(original, await ascii(exifIfd, 0x9011));
  const digitized = await ascii(exifIfd, 0x9004);
  return digitized ? exifDateToDate(digitized, await ascii(exifIfd, 0x9012)) : null;
}

export function dateFromExif(exif: Buffer): Promise<Date | null> {
  // Sharp and HEIF Exif items may prefix the TIFF header with "Exif\0\0".
  const start = exif.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? 6 : 0;
  const tiff = exif.subarray(start);
  return dateFromTiff(async (at, length) => tiff.subarray(at, at + length));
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
    if (tiffStart >= exifBytes) return null;
    return await dateFromExif(data.subarray(tiffStart, exifBytes));
  } finally {
    await file.close();
  }
}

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

async function photoExifDate(sourcePath: string): Promise<Date | null> {
  // Sharp reads the EXIF block of JPEG, PNG, WebP and AVIF without decoding the image.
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
    const date = plausibleDate(Date.parse(normalize(value)));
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
    if (isHeif(mimeType)) return await heifExifDate(sourcePath);
    // Sharp gives no EXIF block for a TIFF.
    if (mimeType === 'image/tiff') return await tiffDate(sourcePath);
    if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml')
      return await photoExifDate(sourcePath);
    if (mimeType.startsWith('video/')) return await videoDate(sourcePath);
  } catch {
    // Damaged or unusual metadata never blocks an upload or maintenance.
  }
  return null;
}

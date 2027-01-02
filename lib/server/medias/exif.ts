import { open } from 'fs/promises';
import { isHeif } from '@/lib/utils/mimeTypes';

// Reading EXIF, wherever a photo keeps it. Every offset and count comes from the file, so each
// read is small whatever they say.

const HEIF_META_BYTES = 1024 * 1024;
const EXIF_MAX_BYTES = 256 * 1024;
const IFD_MAX_ENTRIES = 1000;
// The longest texts read are IDs of 37 bytes.
const ASCII_MAX_BYTES = 64;

/** Bytes at a place in a file or a buffer; fewer when it ends there. */
export type ReadBytes = (at: number, length: number) => Promise<Buffer>;
export type Ifd = Map<number, { type: number; count: number; value: Buffer }>;

export const bytesOf =
  (data: Buffer): ReadBytes =>
  async (at, length) =>
    data.subarray(at, at + length);

/** Reads tag lists (IFDs) written in one byte order. */
export function ifdReader(read: ReadBytes, little: boolean) {
  const u16 = (b: Buffer, at: number) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (b: Buffer, at: number) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  return {
    u16,
    u32,
    async ifd(offset: number): Promise<Ifd> {
      const tags: Ifd = new Map();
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
    },
    async ascii(tags: Ifd, tag: number): Promise<string | null> {
      const entry = tags.get(tag);
      if (entry?.type !== 2) return null;
      const length = Math.min(entry.count, ASCII_MAX_BYTES);
      // Values over four bytes are stored at an offset; shorter ones inline.
      const text = length > 4 ? await read(u32(entry.value, 0), length) : entry.value;
      return text.length < length ? null : text.toString('latin1', 0, length).replace(/\0.*$/s, '');
    },
  };
}

/** The Exif tags of an EXIF block or a TIFF file, which are built the same way. */
export async function readExifTags(read: ReadBytes) {
  const header = await read(0, 8);
  const order = header.toString('latin1', 0, 2);
  if (header.length < 8 || (order !== 'II' && order !== 'MM')) return null;
  const reader = ifdReader(read, order === 'II');
  // Not 43, a BigTIFF: its offsets are written differently.
  if (reader.u16(header, 2) !== 42) return null;
  const pointer = (await reader.ifd(reader.u32(header, 4))).get(0x8769);
  return pointer ? { ...reader, tags: await reader.ifd(reader.u32(pointer.value, 0)) } : null;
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
    if (extents > 0) {
      first.offset = base + read(p + indexSize, offsetSize);
      first.length = read(p + indexSize + offsetSize, lengthSize);
    }
    // Only the first extent is used, so the others are skipped at once.
    p += extents * (indexSize + offsetSize + lengthSize);
    // Only items stored in the file itself (construction method 0) can be read directly.
    if (id === exifId) return method === 0 && first.length > 4 ? first : null;
  }
  return null;
}

async function heifExif(sourcePath: string): Promise<Buffer | null> {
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
    return tiffStart >= exifBytes ? null : withoutPrefix(data.subarray(tiffStart, exifBytes));
  } finally {
    await file.close();
  }
}

// Sharp and HEIF Exif items may prefix the TIFF header with "Exif\0\0".
const withoutPrefix = (exif: Buffer) =>
  exif.toString('latin1', 0, 6) === 'Exif\0\0' ? exif.subarray(6) : exif;

/** A photo's EXIF block, from its TIFF header on; null when it has none. */
export async function readExifBlock(sourcePath: string, mimeType: string): Promise<Buffer | null> {
  if (isHeif(mimeType)) return heifExif(sourcePath);
  // Sharp reads the EXIF block of JPEG, PNG, WebP and AVIF without decoding the image.
  const sharp = (await import('sharp')).default;
  const { exif } = await sharp(sourcePath).metadata();
  return exif ? withoutPrefix(exif) : null;
}

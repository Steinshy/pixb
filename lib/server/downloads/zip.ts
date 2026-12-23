import { createReadStream } from 'node:fs';
import { crc32 } from 'node:zlib';

/** One file of an archive. `size` must be its exact size on disk. */
export type ZipEntry = { name: string; path: string; size: number; date: Date };

// Files are stored as they are: photos, videos and PDFs are already compressed.
// ZIP64 fields are used only where a file, an offset or the file count needs them.
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;
const ZIP64_VERSION = 45;
// Sizes and checksum follow each file (bit 3); names are UTF-8 (bit 11).
const FLAGS = 0x0808;
const REGULAR_FILE = (0o100644 << 16) >>> 0;

const isLarge = (size: number) => size >= MAX_32;
const versionFor = (zip64: boolean) => (zip64 ? ZIP64_VERSION : 20);

function dosDateTime(date: Date): number {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return ((day << 16) | time) >>> 0;
}

// The ZIP64 extra field: the 64-bit values whose 32-bit places are filled with ones.
function zip64Extra(values: number[]): Buffer {
  if (!values.length) return Buffer.alloc(0);
  const extra = Buffer.alloc(4 + values.length * 8);
  extra.writeUInt16LE(1, 0);
  extra.writeUInt16LE(values.length * 8, 2);
  values.forEach((value, index) => extra.writeBigUInt64LE(BigInt(value), 4 + index * 8));
  return extra;
}

function localHeader(entry: ZipEntry, name: Buffer): Buffer {
  const large = isLarge(entry.size);
  const extra = zip64Extra(large ? [0, 0] : []);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(versionFor(large), 4);
  header.writeUInt16LE(FLAGS, 6);
  header.writeUInt32LE(dosDateTime(entry.date), 10);
  header.writeUInt32LE(large ? MAX_32 : 0, 18);
  header.writeUInt32LE(large ? MAX_32 : 0, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(extra.length, 28);
  return Buffer.concat([header, name, extra]);
}

function dataDescriptor(size: number, crc: number): Buffer {
  const large = isLarge(size);
  const descriptor = Buffer.alloc(large ? 24 : 16);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(crc, 4);
  if (large) {
    descriptor.writeBigUInt64LE(BigInt(size), 8);
    descriptor.writeBigUInt64LE(BigInt(size), 16);
  } else {
    descriptor.writeUInt32LE(size, 8);
    descriptor.writeUInt32LE(size, 12);
  }
  return descriptor;
}

function directoryRecord(entry: ZipEntry, name: Buffer, offset: number, crc: number): Buffer {
  const large = isLarge(entry.size);
  const far = offset >= MAX_32;
  const extra = zip64Extra([...(large ? [entry.size, entry.size] : []), ...(far ? [offset] : [])]);
  const record = Buffer.alloc(46);
  record.writeUInt32LE(0x02014b50, 0);
  record.writeUInt16LE((3 << 8) | ZIP64_VERSION, 4);
  record.writeUInt16LE(versionFor(large || far), 6);
  record.writeUInt16LE(FLAGS, 8);
  record.writeUInt32LE(dosDateTime(entry.date), 12);
  record.writeUInt32LE(crc, 16);
  record.writeUInt32LE(large ? MAX_32 : entry.size, 20);
  record.writeUInt32LE(large ? MAX_32 : entry.size, 24);
  record.writeUInt16LE(name.length, 28);
  record.writeUInt16LE(extra.length, 30);
  record.writeUInt32LE(REGULAR_FILE, 38);
  record.writeUInt32LE(far ? MAX_32 : offset, 42);
  return Buffer.concat([record, name, extra]);
}

function archiveEnd(count: number, size: number, offset: number): Buffer {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Math.min(count, MAX_16), 8);
  end.writeUInt16LE(Math.min(count, MAX_16), 10);
  end.writeUInt32LE(Math.min(size, MAX_32), 12);
  end.writeUInt32LE(Math.min(offset, MAX_32), 16);
  if (count < MAX_16 && size < MAX_32 && offset < MAX_32) return end;
  const zip64 = Buffer.alloc(76);
  zip64.writeUInt32LE(0x06064b50, 0);
  zip64.writeBigUInt64LE(44n, 4);
  zip64.writeUInt16LE((3 << 8) | ZIP64_VERSION, 12);
  zip64.writeUInt16LE(ZIP64_VERSION, 14);
  zip64.writeBigUInt64LE(BigInt(count), 24);
  zip64.writeBigUInt64LE(BigInt(count), 32);
  zip64.writeBigUInt64LE(BigInt(size), 40);
  zip64.writeBigUInt64LE(BigInt(offset), 48);
  // The locator that leads readers to the record above.
  zip64.writeUInt32LE(0x07064b50, 56);
  zip64.writeBigUInt64LE(BigInt(offset + size), 64);
  zip64.writeUInt32LE(1, 72);
  return Buffer.concat([zip64, end]);
}

/** Streams the archive, one file open at a time and never a whole file in memory. */
export async function* zipChunks(entries: ZipEntry[]): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const header = localHeader(entry, name);
    yield header;
    let crc = 0;
    let read = 0;
    for await (const chunk of createReadStream(entry.path) as AsyncIterable<Buffer>) {
      crc = crc32(chunk, crc);
      read += chunk.length;
      yield chunk;
    }
    // The size decided this file's headers: fail the download rather than hand over a broken file.
    if (read !== entry.size) throw new Error('A file changed while it was being downloaded');
    const descriptor = dataDescriptor(entry.size, crc);
    yield descriptor;
    directory.push(directoryRecord(entry, name, offset, crc));
    offset += header.length + entry.size + descriptor.length;
  }
  const records = Buffer.concat(directory);
  yield records;
  yield archiveEnd(entries.length, records.length, offset);
}

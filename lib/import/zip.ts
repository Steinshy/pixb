import { plausibleDate } from '@/lib/utils/plausibleDate';

/** A file inside a ZIP. Its content is only read by `open`. */
export type ZipItem = {
  path: string;
  size: number;
  crc32: number;
  /** As UTC ISO 8601, when the ZIP has a date for it. */
  modified?: string;
  open: () => Promise<Blob>;
};

/**
 * `notZip`: another kind of file, such as a .tgz. `damaged`: a ZIP that can't be read. `oldBrowser`:
 * a good ZIP, in a browser that can't unpack it.
 */
export class ZipError extends Error {
  constructor(
    readonly code: 'notZip' | 'damaged' | 'oldBrowser',
    readonly zip: File,
  ) {
    super(`${zip.name}: ${code}`);
  }
}

const LOCAL_HEADER_BYTES = 30;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

type Entry = {
  offset: number;
  size: number;
  compressedSize: number;
  compressionMethod: number;
};

const HOUR_MS = 60 * 60 * 1000;
const CALIFORNIA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  timeZoneName: 'short',
});

/** A ZIP's own dates don't say their time zone. Google writes them in the time of California. */
function californiaTime(raw: number): Date {
  const [day, time] = [raw >>> 16, raw & 0xffff];
  const winter =
    Date.UTC(
      1980 + (day >>> 9),
      ((day >>> 5) & 15) - 1,
      day & 31,
      time >>> 11,
      (time >>> 5) & 63,
      (time & 31) * 2,
    ) +
    8 * HOUR_MS;
  return new Date(CALIFORNIA.format(winter).endsWith('PDT') ? winter - HOUR_MS : winter);
}

/** ZIPs begin in 1980, which is what a file without a date gets. */
const dated = (date: Date) =>
  date.getFullYear() > 1980 ? plausibleDate(date.getTime())?.toISOString() : undefined;

/** Safari before 16.4, Chrome before 103 and Firefox before 113 can't. */
function canUnpack(): boolean {
  try {
    return !!new DecompressionStream('deflate-raw');
  } catch {
    return false;
  }
}

// The browser unpacks on its own, so the library only reads the list of files: no workers and no
// WebAssembly, which PixB's security policy blocks.
async function openEntry(zip: File, entry: Entry): Promise<Blob> {
  const damaged = new ZipError('damaged', zip);
  const header = new DataView(
    await zip.slice(entry.offset, entry.offset + LOCAL_HEADER_BYTES).arrayBuffer(),
  );
  if (
    header.byteLength < LOCAL_HEADER_BYTES ||
    header.getUint32(0, true) !== LOCAL_HEADER_SIGNATURE
  )
    throw damaged;
  const start =
    entry.offset + LOCAL_HEADER_BYTES + header.getUint16(26, true) + header.getUint16(28, true);
  const data = zip.slice(start, start + entry.compressedSize);
  // Stored as it is: a piece of the ZIP, which takes no memory however large it is.
  if (entry.compressionMethod === STORED && data.size === entry.size) return data;
  if (entry.compressionMethod !== DEFLATED) throw damaged;
  let unpacked = 0;
  const limit = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      unpacked += chunk.length;
      // A few bytes can unpack to terabytes; stop at the size the ZIP announced.
      if (unpacked > entry.size) throw damaged;
      controller.enqueue(chunk);
    },
  });
  const content = data
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .pipeThrough(limit);
  const blob = await new Response(content).blob().catch(() => null);
  if (blob?.size !== entry.size) throw damaged;
  return blob;
}

/** Lists the files of a ZIP from the index at its end, without reading the files themselves. */
export async function listZip(zip: File): Promise<ZipItem[]> {
  const { ZipReader, BlobReader, isZipFile } =
    await import('@zip.js/zip.js/lib/zip-core-custom.js');
  if (!(await isZipFile(new BlobReader(zip)).catch(() => false))) {
    const start = new Uint8Array(await zip.slice(0, 2).arrayBuffer());
    // "PK": it began as a ZIP, so the download stopped before its end.
    throw new ZipError(start[0] === 0x50 && start[1] === 0x4b ? 'damaged' : 'notZip', zip);
  }
  const items: ZipItem[] = [];
  const unpacks = canUnpack();
  try {
    // Paths are only compared, never written to, so an unusual one is no reason to refuse the ZIP.
    const reader = new ZipReader(new BlobReader(zip), { filenameValidation: 'tolerant' });
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
      if (entry.encrypted) throw new ZipError('damaged', zip);
      const { offset, uncompressedSize: size, compressedSize, compressionMethod } = entry;
      // Said now: later, the details of the photos would only seem to be missing.
      if (compressionMethod === DEFLATED && !unpacks) throw new ZipError('oldBrowser', zip);
      items.push({
        path: entry.filename,
        size,
        crc32: entry.crc32 ?? 0,
        modified: dated(
          // An exact date, which only some ZIPs have.
          entry.extraFieldExtendedTimestamp
            ? entry.lastModDate
            : californiaTime(Number(entry.rawLastModDate)),
        ),
        open: () => openEntry(zip, { offset, size, compressedSize, compressionMethod }),
      });
    }
  } catch (error) {
    throw error instanceof ZipError ? error : new ZipError('damaged', zip);
  }
  return items;
}

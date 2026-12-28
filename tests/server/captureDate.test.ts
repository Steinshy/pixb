import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const probe = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@/lib/server/medias/storage', () => ({ runFfprobe: probe.run }));

import {
  chooseCaptureDate,
  dateFromExif,
  exifDateToDate,
  findHeifExif,
  parseServiceDate,
  readCaptureDate,
  videoDateFromTags,
} from '@/lib/server/medias/captureDate';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-capture-'));
});
afterAll(async () => {
  if (!path.basename(dir).startsWith('pixb-capture-')) throw Error('Unsafe cleanup');
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => probe.run.mockReset());

// A real JPEG whose EXIF block is written by libvips, like a camera's.
async function jpeg(name: string, exif?: Record<string, string>) {
  const file = path.join(dir, name);
  let image = sharp({ create: { width: 8, height: 8, channels: 3, background: '#c84' } }).jpeg();
  if (exif) image = image.withExif({ IFD0: { Make: 'PixB' }, IFD2: exif });
  await writeFile(file, await image.toBuffer());
  return file;
}

type HeifShape = {
  iinfVersion?: 0 | 1;
  infeVersion?: 1 | 2 | 3;
  ilocVersion?: 0 | 1 | 2;
  /** Bytes of the offsets and lengths, and of the base offset (none when 0). */
  wide?: 4 | 8;
  base?: 0 | 4;
  /** 1 means the item is stored inside the meta box, not at a place in the file. */
  method?: 0 | 1;
  extents?: number;
  /** How the meta box says its size: plainly, in 64 bits, or "up to the end of the file". */
  metaSize?: 'plain' | '64-bit' | 'rest';
  without?: 'iinf' | 'iloc' | 'exif item' | 'exif place';
  itemLength?: number;
  tiffAt?: number;
};

// The smallest HEIF container with an Exif item: ftyp, meta (iinf + iloc), and the item bytes.
function heifWithExif(tiff: Buffer, shape: HeifShape = {}): Buffer {
  const { iinfVersion = 0, infeVersion = 2, ilocVersion = 1, wide = 4, base = 0 } = shape;
  const { method = 0, extents = 1, metaSize = 'plain', without, tiffAt = 6 } = shape;
  const uint = (value: number, bytes: number) => {
    const b = Buffer.alloc(bytes);
    if (bytes) b.writeUIntBE(value, Math.max(0, bytes - 6), Math.min(bytes, 6));
    return b;
  };
  const u16 = (value: number) => uint(value, 2);
  const u32 = (value: number) => uint(value, 4);
  const box = (type: string, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]);
  };
  const full = (version: number) => Buffer.from([version, 0, 0, 0]);
  const infe = (id: number, type: string) =>
    box(
      'infe',
      full(infeVersion),
      uint(id, infeVersion === 3 ? 4 : 2),
      u16(0),
      Buffer.from(`${type}\0`, 'latin1'),
    );
  // The Exif item: offset to the TIFF header (6, past "Exif\0\0"), then the EXIF block.
  const item = Buffer.concat([u32(tiffAt), Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const build = (offset: number) => {
    const names = [infe(1, 'hvc1'), ...(without === 'exif item' ? [] : [infe(2, 'Exif')])];
    const iinf = box('iinf', full(iinfVersion), uint(names.length, iinfVersion ? 4 : 2), ...names);
    const idBytes = ilocVersion === 2 ? 4 : 2;
    const entry = (id: number, at: number, length: number) =>
      Buffer.concat([
        uint(id, idBytes),
        ...(ilocVersion ? [u16(method)] : []),
        u16(0),
        uint(base && 10, base),
        u16(extents),
        // Later extents hold the rest of an item; only the first one says where it starts.
        ...Array.from({ length: extents }, (_, i) => [
          uint(i ? 1 : at - (base && 10), wide),
          uint(i ? 1 : length, wide),
        ]).flat(),
      ]);
    const places = [
      entry(1, 10, 0),
      ...(without === 'exif place' ? [] : [entry(2, offset, shape.itemLength ?? item.length)]),
    ];
    const iloc = box(
      'iloc',
      full(ilocVersion),
      u16((wide << 12) | (wide << 8) | (base << 4)),
      uint(places.length, idBytes),
      ...places,
    );
    const children = [
      full(0),
      ...(without === 'iinf' ? [] : [iinf]),
      ...(without === 'iloc' ? [] : [iloc]),
    ];
    const meta = box('meta', ...children);
    if (metaSize === 'rest') meta.writeUInt32BE(0);
    return Buffer.concat([
      box('ftyp', Buffer.from('heicmif1', 'latin1')),
      metaSize === '64-bit'
        ? Buffer.concat([u32(1), Buffer.from('meta'), uint(meta.length + 8, 8), ...children])
        : meta,
    ]);
  };
  const head = build(10);
  return Buffer.concat([build(head.length), item]);
}

describe('dates from another photo service', () => {
  const HOUR = 60 * 60 * 1000;
  const own = new Date('2024-07-04T16:22:10Z');
  const later = (ms: number) => new Date(own.getTime() + ms);

  it('uses whichever date exists', () => {
    expect(chooseCaptureDate(null)).toBeNull();
    expect(chooseCaptureDate(null, null)).toBeNull();
    expect(chooseCaptureDate(own)).toBe(own);
    expect(chooseCaptureDate(own, null)).toBe(own);
    expect(chooseCaptureDate(null, own)).toBe(own);
  });

  it.each([0, 2 * HOUR, 14 * HOUR, -14 * HOUR])(
    "keeps the file's own date when a time zone explains a gap of %s ms",
    (gap) => expect(chooseCaptureDate(own, later(gap))).toBe(own),
  );

  it.each([14 * HOUR + 1000, -14 * HOUR - 1000, 3 * 365 * 24 * HOUR])(
    'uses the date corrected in the service when it is %s ms away',
    (gap) => expect(chooseCaptureDate(own, later(gap))).toEqual(later(gap)),
  );

  it('reads UTC dates, with or without milliseconds', () => {
    expect(parseServiceDate('2024-07-04T16:22:10Z')).toEqual(own);
    expect(parseServiceDate('2024-07-04T16:22:10.250Z')).toEqual(later(250));
    expect(parseServiceDate('1900-01-01T00:00:00Z')).toEqual(new Date('1900-01-01T00:00:00Z'));
  });

  it.each([
    '',
    'undefined',
    'yesterday',
    '1720110130',
    '2024-07-04',
    '2024-07-04T16:22:10',
    '2024-07-04T16:22:10+02:00',
    '2024-02-31T10:00:00Z',
    '2024-13-01T10:00:00Z',
    '1899-12-31T23:59:59Z',
    '1970-01-01T00:00:00Z',
  ])('refuses %j', (value) => expect(parseServiceDate(value)).toBeNull());

  it('refuses a date more than a day ahead', () => {
    const ahead = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
    expect(parseServiceDate(ahead(23))).not.toBeNull();
    expect(parseServiceDate(ahead(48))).toBeNull();
  });
});

describe('EXIF capture dates', () => {
  it('applies the recorded time zone, and keeps wall-clock time without one', () => {
    expect(exifDateToDate('2024:07:04 18:22:10', '+02:00')).toEqual(
      new Date('2024-07-04T16:22:10Z'),
    );
    expect(exifDateToDate('2024:07:04 18:22:10', '-0530')).toEqual(
      new Date('2024-07-04T23:52:10Z'),
    );
    expect(exifDateToDate('2024:07:04 18:22:10')).toEqual(new Date('2024-07-04T18:22:10Z'));
  });

  it.each([
    ['0000:00:00 00:00:00'],
    ['2024:13:04 18:22:10'],
    ['1850:01:01 10:00:00'],
    ['2999:01:01 10:00:00'],
    ['yesterday'],
  ])('rejects the unusable date %s', (value) => {
    expect(exifDateToDate(value)).toBeNull();
  });

  it('reads DateTimeOriginal and its offset from a real JPEG', async () => {
    const file = await jpeg('original.jpg', {
      DateTimeOriginal: '2024:07:04 18:22:10',
      OffsetTimeOriginal: '+02:00',
      DateTimeDigitized: '2025:01:01 00:00:00',
    });
    await expect(readCaptureDate(file, 'image/jpeg')).resolves.toEqual(
      new Date('2024-07-04T16:22:10Z'),
    );
  });

  it('falls back to DateTimeDigitized', async () => {
    const file = await jpeg('digitized.jpg', { DateTimeDigitized: '2023:02:01 08:00:00' });
    await expect(readCaptureDate(file, 'image/jpeg')).resolves.toEqual(
      new Date('2023-02-01T08:00:00Z'),
    );
  });

  it('has no date for pictures without EXIF, damaged files, and other files', async () => {
    await expect(readCaptureDate(await jpeg('plain.jpg'), 'image/jpeg')).resolves.toBeNull();
    const broken = path.join(dir, 'broken.jpg');
    await writeFile(broken, 'not a picture');
    await expect(readCaptureDate(broken, 'image/jpeg')).resolves.toBeNull();
    await expect(readCaptureDate(broken, 'application/pdf')).resolves.toBeNull();
    await expect(readCaptureDate(broken, 'image/svg+xml')).resolves.toBeNull();
    await expect(dateFromExif(Buffer.from('Exif\0\0XX*\0'))).resolves.toBeNull();
  });

  it('reads the Exif item of a HEIC photo', async () => {
    const { exif } = await sharp(
      await sharp({ create: { width: 2, height: 2, channels: 3, background: '#000' } })
        .jpeg()
        .withExif({
          IFD2: { DateTimeOriginal: '2025:08:14 09:30:00', OffsetTimeOriginal: '+09:00' },
        })
        .toBuffer(),
    ).metadata();
    const heic = heifWithExif(exif!.subarray(6));
    expect(findHeifExif(heic)).toEqual({
      offset: heic.length - (exif!.length + 4),
      length: exif!.length + 4,
    });
    const file = path.join(dir, 'IMG_0001.HEIC');
    await writeFile(file, heic);
    await expect(readCaptureDate(file, 'image/heic')).resolves.toEqual(
      new Date('2025-08-14T00:30:00Z'),
    );
    // Only HEIC and HEIF go to this reader, though a TIFF gets a preview like them.
    await expect(readCaptureDate(file, 'image/tiff')).resolves.toBeNull();
  });

  describe('HEIC containers', () => {
    const tiff = tiffWithDates({ 0x9003: '2025:08:14 09:30:00' });
    const read = async (heic: Buffer) => {
      const file = path.join(dir, 'shape.heic');
      await writeFile(file, heic);
      return readCaptureDate(file, 'image/heic');
    };

    it.each<[string, HeifShape]>([
      ['a longer item list', { iinfVersion: 1 }],
      ['32-bit item numbers', { infeVersion: 3, ilocVersion: 2 }],
      ['the first version of the place list', { ilocVersion: 0 }],
      ['64-bit offsets', { wide: 8 }],
      ['offsets counted from a base', { base: 4 }],
      ['an item in several pieces', { extents: 2 }],
      ['a 64-bit box size', { metaSize: '64-bit' }],
      ['a box that runs to the end of the file', { metaSize: 'rest' }],
    ])('reads the date with %s', async (_, shape) => {
      expect(await read(heifWithExif(tiff, shape))).toEqual(new Date('2025-08-14T09:30:00Z'));
    });

    it.each<[string, HeifShape]>([
      ['no item list', { without: 'iinf' }],
      ['no place list', { without: 'iloc' }],
      ['no Exif item', { without: 'exif item' }],
      ['an Exif item without a place', { without: 'exif place' }],
      ['an item list too old to name types', { infeVersion: 1 }],
      ['an Exif item outside the file bytes', { method: 1 }],
      ['an empty Exif item', { itemLength: 4 }],
      ['an Exif item that points past its end', { tiffAt: 100_000 }],
    ])('has no date with %s', async (_, shape) => {
      expect(await read(heifWithExif(tiff, shape))).toBeNull();
    });

    it('has no date for a HEIC cut short anywhere, and never fails', async () => {
      const heic = heifWithExif(tiff, { metaSize: '64-bit' });
      for (let end = 0; end < heic.length - tiff.length; end++)
        expect(await read(heic.subarray(0, end))).toBeNull();
    });
  });

  it('has no date for a HEIC without an Exif item', async () => {
    const file = path.join(dir, 'no-exif.heic');
    await writeFile(file, Buffer.from('\0\0\0\x10ftypheicmif1'));
    await expect(readCaptureDate(file, 'image/heif')).resolves.toBeNull();
  });
});

/** A TIFF's bytes: header, picture, then the EXIF directory, its texts and the first directory. */
function tiffWithDates(
  dates: Record<number, string>,
  { big = false, picture = 16, magic = 42, entries = 0 } = {},
) {
  const u16 = (value: number) => {
    const b = Buffer.alloc(2);
    return (big ? b.writeUInt16BE(value) : b.writeUInt16LE(value), b);
  };
  const u32 = (value: number) => {
    const b = Buffer.alloc(4);
    return (big ? b.writeUInt32BE(value) : b.writeUInt32LE(value), b);
  };
  const directory = (tags: Buffer[], count = tags.length) =>
    Buffer.concat([u16(count), ...tags, u32(0)]);
  const texts = Object.entries(dates).map(
    ([tag, text]) => [Number(tag), Buffer.from(`${text}\0`)] as const,
  );
  const exifAt = 8 + picture;
  let textAt = exifAt + 2 + texts.length * 12 + 4;
  const tags = texts.map(([tag, text]) => {
    // Up to four bytes fit in the directory itself.
    const value = text.length > 4 ? u32(textAt) : Buffer.concat([text, Buffer.alloc(4)], 4);
    const entry = Buffer.concat([u16(tag), u16(2), u32(text.length), value]);
    textAt += text.length;
    return entry;
  });
  const pointer = Buffer.concat([u16(0x8769), u16(4), u32(1), u32(exifAt)]);
  return Buffer.concat([
    Buffer.from(big ? 'MM' : 'II'),
    u16(magic),
    u32(textAt),
    Buffer.alloc(picture),
    directory(tags),
    ...texts.map(([, text]) => text),
    directory([pointer], entries || 1),
  ]);
}

describe('TIFF capture dates', () => {
  const taken = { 0x9003: '2021:05:06 07:08:09', 0x9011: '+02:00', 0x9004: '2023:01:01 00:00:00' };
  const moment = new Date('2021-05-06T05:08:09Z');
  const read = async (bytes: Buffer) => {
    const file = path.join(dir, 'scan.tif');
    await writeFile(file, bytes);
    return readCaptureDate(file, 'image/tiff');
  };

  it.each([
    ['little-endian', {}],
    ['big-endian', { big: true }],
    ['at the very end of a large file', { picture: 40_000_000 }],
    ['behind a directory that says it is endless', { entries: 65_535 }],
  ])('reads the date and its offset: %s', async (_, shape) => {
    expect(await read(tiffWithDates(taken, shape))).toEqual(moment);
  });

  it('reads the directory at the start of a file too', async () => {
    const bytes = tiffWithDates(taken, { picture: 0 });
    expect(await read(Buffer.concat([bytes, Buffer.alloc(100_000)]))).toEqual(moment);
  });

  it('falls back to the date it was scanned', async () => {
    expect(await read(tiffWithDates({ 0x9004: '2023:01:01 00:00:00' }))).toEqual(
      new Date('2023-01-01T00:00:00Z'),
    );
  });

  it('keeps the wall-clock time when the offset is only a letter', async () => {
    expect(await read(tiffWithDates({ 0x9003: '2021:05:06 07:08:09', 0x9011: 'Z' }))).toEqual(
      new Date('2021-05-06T07:08:09Z'),
    );
  });

  it('has no date for a BigTIFF, a plain scan or an unusable date', async () => {
    expect(await read(tiffWithDates(taken, { magic: 43 }))).toBeNull();
    expect(await read(tiffWithDates({}))).toBeNull();
    expect(await read(tiffWithDates({ 0x9003: '0000:00:00 00:00:00' }))).toBeNull();
    const plain = sharp({ create: { width: 8, height: 8, channels: 3, background: '#c84' } });
    expect(await read(await plain.tiff().toBuffer())).toBeNull();
  });

  it('has no date for a TIFF cut short anywhere, and never fails', async () => {
    const bytes = tiffWithDates(taken);
    // The first directory comes last, and its closing four bytes are never read.
    for (let end = 0; end < bytes.length - 4; end++)
      expect(await read(bytes.subarray(0, end))).toBeNull();
  });

  it('reads only small pieces, whatever offsets and sizes a file claims', async () => {
    const bytes = tiffWithDates(taken);
    const alloc = vi.spyOn(Buffer, 'alloc');
    try {
      for (let at = 4; at < bytes.length; at++) {
        const wrong = Buffer.from(bytes);
        wrong.fill(0xff, at, Math.min(at + 4, bytes.length));
        await read(wrong);
      }
      expect(Math.max(...alloc.mock.calls.map(([size]) => size))).toBe(12_000);
    } finally {
      alloc.mockRestore();
    }
  });
});

describe('video capture dates', () => {
  it("prefers Apple's local date with its offset", () => {
    expect(
      videoDateFromTags({
        'com.apple.quicktime.creationdate': '2024-07-04T18:22:10+0200',
        creation_time: '2024-07-04T16:30:00.000000Z',
      }),
    ).toEqual(new Date('2024-07-04T16:22:10Z'));
    expect(videoDateFromTags({ creation_time: '2023-12-31T23:59:59.123456Z' })).toEqual(
      new Date('2023-12-31T23:59:59.123Z'),
    );
  });

  it.each(['1904-01-01T00:00:00.000000Z', '1970-01-01T00:00:00.000000Z', 'garbage'])(
    'ignores the unset creation time %s',
    (creation_time) => {
      expect(videoDateFromTags({ creation_time })).toBeNull();
    },
  );

  it('reads the tags with ffprobe, and has no date without ffprobe', async () => {
    probe.run.mockResolvedValueOnce(
      JSON.stringify({ format: { tags: { creation_time: '2022-05-06T07:08:09.000000Z' } } }),
    );
    await expect(readCaptureDate('/media/clip.mov', 'video/quicktime')).resolves.toEqual(
      new Date('2022-05-06T07:08:09Z'),
    );
    expect(probe.run).toHaveBeenCalledWith('/media/clip.mov', [
      '-show_entries',
      'format_tags=com.apple.quicktime.creationdate,creation_time',
      '-of',
      'json',
    ]);
    probe.run.mockResolvedValueOnce(null);
    await expect(readCaptureDate('/media/clip.mp4', 'video/mp4')).resolves.toBeNull();
    for (const untagged of ['{}', '{"format":{}}']) {
      probe.run.mockResolvedValueOnce(untagged);
      await expect(readCaptureDate('/media/clip.mp4', 'video/mp4')).resolves.toBeNull();
    }
    probe.run.mockResolvedValueOnce('not json');
    await expect(readCaptureDate('/media/clip.mp4', 'video/mp4')).resolves.toBeNull();
  });
});

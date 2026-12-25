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

// The smallest HEIF container with an Exif item: ftyp, meta (iinf + iloc), and the item bytes.
function heifWithExif(tiff: Buffer): Buffer {
  const box = (type: string, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + body.length);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const full = (version: number) => Buffer.from([version, 0, 0, 0]);
  const u16 = (value: number) => Buffer.from([value >> 8, value & 255]);
  const u32 = (value: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(value);
    return b;
  };
  const infe = (id: number, type: string) =>
    box('infe', full(2), u16(id), u16(0), Buffer.from(`${type}\0`, 'latin1'));
  // The Exif item: offset to the TIFF header (6, past "Exif\0\0"), then the EXIF block.
  const item = Buffer.concat([u32(6), Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const build = (offset: number) => {
    const iinf = box('iinf', full(0), u16(2), infe(1, 'hvc1'), infe(2, 'Exif'));
    // Version 1 iloc, 4-byte offsets and lengths, construction method 0 (the file itself).
    const entry = (id: number, at: number, length: number) =>
      Buffer.concat([u16(id), u16(0), u16(0), u16(1), u32(at), u32(length)]);
    const iloc = box(
      'iloc',
      full(1),
      u16(0x4400),
      u16(2),
      entry(1, 0, 0),
      entry(2, offset, item.length),
    );
    return Buffer.concat([
      box('ftyp', Buffer.from('heicmif1', 'latin1')),
      box('meta', full(0), iinf, iloc),
    ]);
  };
  const head = build(0);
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
    expect(dateFromExif(Buffer.from('Exif\0\0XX*\0'))).toBeNull();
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

  it('has no date for a HEIC without an Exif item', async () => {
    const file = path.join(dir, 'no-exif.heic');
    await writeFile(file, Buffer.from('\0\0\0\x10ftypheicmif1'));
    await expect(readCaptureDate(file, 'image/heif')).resolves.toBeNull();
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
    probe.run.mockResolvedValueOnce('not json');
    await expect(readCaptureDate('/media/clip.mp4', 'video/mp4')).resolves.toBeNull();
  });
});

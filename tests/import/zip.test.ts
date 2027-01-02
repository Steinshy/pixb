import { afterEach, describe, expect, it, vi } from 'vitest';
import { listZip } from '@/lib/import/zip';
import { makeZip } from './zips';

const LONG = 'the same words again and again, '.repeat(2000);

/** The bytes of a ZIP with some of them changed. */
async function altered(zip: File, change: (bytes: Uint8Array, view: DataView) => void) {
  const bytes = new Uint8Array(await zip.arrayBuffer());
  change(bytes, new DataView(bytes.buffer));
  return new File([bytes], zip.name);
}
const indexOf = (view: DataView, signature: number) => {
  for (let at = 0; at < view.byteLength - 4; at++)
    if (view.getUint32(at, true) === signature) return at;
  throw new Error('Not in this ZIP');
};

afterEach(() => vi.unstubAllGlobals());

describe('reading a ZIP', () => {
  it.each([0, 6])('lists files, and opens them one by one (compression %s)', async (level) => {
    const zip = await makeZip({ 'a/photo.jpg': LONG, 'b/été.txt': 'short' }, { level });
    const items = await listZip(zip);
    expect(items.map(({ path, size }) => [path, size])).toEqual([
      ['a/photo.jpg', LONG.length],
      ['b/été.txt', 5],
    ]);
    expect(await (await items[0].open()).text()).toBe(LONG);
    expect(await (await items[1].open()).text()).toBe('short');
    expect(items[0].crc32).not.toBe(items[1].crc32);
  });

  it('has the date of each file, unless the ZIP says nothing about it', async () => {
    const dates = { 'a.txt': '2021-03-04T05:06:08.000Z' };
    const items = await listZip(await makeZip({ 'a.txt': 'a', 'b.txt': 'b' }, { dates }));
    expect(items.map(({ modified }) => modified)).toEqual(['2021-03-04T05:06:08.000Z', undefined]);
  });

  it('reads a date without a time zone as the time in California, where Google writes them', async () => {
    const raw = (month: number, day: number, hour: number) =>
      (((2026 - 1980) << 25) | (month << 21) | (day << 16) | (hour << 11) | (55 << 5) | 20) >>> 0;
    const rawDates = {
      'winter.txt': raw(12, 25, 3),
      'summer.txt': raw(7, 14, 3),
      'next day.txt': raw(12, 24, 23),
      'none.txt': (1 << 21) | (1 << 16),
    };
    const files = Object.fromEntries(Object.keys(rawDates).map((path) => [path, path]));
    const items = await listZip(await makeZip(files, { rawDates }));
    expect(items.map(({ modified }) => modified)).toEqual([
      '2026-12-25T11:55:40.000Z',
      '2026-07-14T10:55:40.000Z',
      '2026-12-25T07:55:40.000Z',
      undefined,
    ]);
  });

  it('lists nothing in an empty ZIP', async () => {
    expect(await listZip(await makeZip({}))).toEqual([]);
  });

  it('leaves folders out, and keeps odd paths as plain text', async () => {
    const zip = await makeZip({ 'a/': '', '../../etc/passwd': 'x', 'CON:?.jpg': 'y' });
    expect((await listZip(zip)).map((item) => item.path)).toEqual([
      '../../etc/passwd',
      'CON:?.jpg',
    ]);
  });

  it('tells another kind of file from a ZIP that stops too early', async () => {
    await expect(listZip(new File(['\x1f\x8b not a zip'], 'takeout.tgz'))).rejects.toMatchObject({
      code: 'notZip',
      zip: { name: 'takeout.tgz' },
    });
    await expect(listZip(new File([], 'empty.zip'))).rejects.toMatchObject({ code: 'notZip' });
    const zip = await makeZip({ 'a.jpg': LONG });
    const cut = new File([zip.slice(0, 500)], 'cut.zip');
    await expect(listZip(cut)).rejects.toMatchObject({ code: 'damaged', zip: { name: 'cut.zip' } });
  });

  it('refuses a list of files that is damaged or encrypted', async () => {
    const zip = await makeZip({ 'a.jpg': 'content' });
    const broken = await altered(zip, (bytes, view) =>
      bytes.fill(0, indexOf(view, 0x02014b50), indexOf(view, 0x02014b50) + 4),
    );
    await expect(listZip(broken)).rejects.toMatchObject({ code: 'damaged' });
    const encrypted = await altered(zip, (_, view) => {
      const at = indexOf(view, 0x02014b50) + 8;
      view.setUint16(at, view.getUint16(at, true) | 1, true);
    });
    await expect(listZip(encrypted)).rejects.toMatchObject({ code: 'damaged' });
  });

  it('reads a file whose checksum the ZIP leaves out', async () => {
    // An AES field does that. The file is not marked as encrypted, so it opens like any other.
    const aes = new Map([[0x9901, Uint8Array.of(2, 0, 0x41, 0x45, 3, 0, 0)]]);
    const zip = await makeZip({ 'a.jpg': 'content' }, { extraField: aes });
    const [item] = await listZip(
      await altered(zip, (_, view) => view.setUint16(indexOf(view, 0x02014b50) + 10, 99, true)),
    );
    expect(item).toMatchObject({ path: 'a.jpg', size: 7, crc32: 0 });
    expect(await (await item.open()).text()).toBe('content');
  });

  it('says when the browser is too old to unpack, and still reads what is not packed', async () => {
    const packed = await makeZip({ 'a.json': LONG }, { level: 6 });
    const plain = await makeZip({ 'a.jpg': 'content' });
    // Chrome before 103 has it, without this format; older Safari and Firefox don't have it at all.
    const withoutFormat = class {
      constructor() {
        throw new TypeError('Unsupported compression format');
      }
    };
    for (const old of [withoutFormat, undefined]) {
      vi.stubGlobal('DecompressionStream', old);
      await expect(listZip(packed)).rejects.toMatchObject({ code: 'oldBrowser' });
      const [item] = await listZip(plain);
      expect(await (await item.open()).text()).toBe('content');
    }
  });

  it('refuses a file whose own header or packing is unusable', async () => {
    const zip = await makeZip({ 'a.jpg': LONG }, { level: 6 });
    const [noHeader] = await listZip(await altered(zip, (bytes) => bytes.fill(0, 0, 4)));
    await expect(noHeader.open()).rejects.toMatchObject({ code: 'damaged' });
    const [noData] = await listZip(await altered(zip, (bytes) => bytes.fill(255, 40, 90)));
    await expect(noData.open()).rejects.toMatchObject({ code: 'damaged' });
    const [method] = await listZip(
      await altered(zip, (_, view) => view.setUint16(indexOf(view, 0x02014b50) + 10, 12, true)),
    );
    await expect(method.open()).rejects.toMatchObject({ code: 'damaged' });
  });

  it.each([10, LONG.length * 2])(
    'stops at the announced size, here %s bytes, whatever the content unpacks to',
    async (size) => {
      const zip = await makeZip({ 'a.jpg': LONG }, { level: 6 });
      const [item] = await listZip(
        await altered(zip, (_, view) => view.setUint32(indexOf(view, 0x02014b50) + 24, size, true)),
      );
      expect(item.size).toBe(size);
      await expect(item.open()).rejects.toMatchObject({ code: 'damaged' });
    },
  );
});

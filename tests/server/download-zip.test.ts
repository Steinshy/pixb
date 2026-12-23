import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Pretends to be files of any size, so the 64-bit fields are tested without writing gigabytes.
const pretend = vi.hoisted(() => new Map<string, () => Iterable<Buffer>>());
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    createReadStream: (file: string) => pretend.get(file)?.() ?? fs.createReadStream(file),
  };
});

import { safeFileName, uniqueNames } from '@/lib/server/downloads/names';
import { zipChunks, type ZipEntry } from '@/lib/server/downloads/zip';

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'pixb-zip-'));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

async function entry(name: string, content: string | Buffer): Promise<ZipEntry> {
  const data = Buffer.from(content);
  const file = path.join(folder, crypto.randomUUID());
  await writeFile(file, data);
  return { name, path: file, size: data.length, date: new Date(2026, 5, 7, 8, 9, 10) };
}
async function archive(entries: ZipEntry[]): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of zipChunks(entries)) chunks.push(chunk);
  return Buffer.concat(chunks);
}
// Reads an archive the way unzip tools do: from the directory at its end.
function read(zip: Buffer) {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const [crc, size] = [zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 24)];
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    expect(zip.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    const day = zip.readUInt16LE(at + 14);
    at += 46 + nameLength + zip.readUInt16LE(at + 30);
    return { name, data, year: (day >> 9) + 1980, month: (day >> 5) & 15, day: day & 31 };
  });
}

describe('ZIP archives', () => {
  it('returns every file byte for byte, with its name and date', async () => {
    const picture = Buffer.from(Array.from({ length: 200_000 }, (_, index) => index % 251));
    const entries = [
      await entry('Été à la mer 🌊.jpg', picture),
      await entry('empty.txt', ''),
      await entry('note.txt', 'hello'),
    ];
    const zip = await archive(entries);
    const files = read(zip);
    expect(files.map((file) => file.name)).toEqual([
      'Été à la mer 🌊.jpg',
      'empty.txt',
      'note.txt',
    ]);
    expect(files[0].data.equals(picture)).toBe(true);
    expect(files[2].data.toString()).toBe('hello');
    expect(files[0]).toMatchObject({ year: 2026, month: 6, day: 7 });
  });

  it('fails instead of finishing a broken archive when a file changed or disappeared', async () => {
    const changed = await entry('note.txt', 'hello');
    await writeFile(changed.path, 'hello again');
    await expect(archive([changed])).rejects.toThrow('changed');
    const gone = await entry('gone.txt', 'hello');
    await rm(gone.path);
    await expect(archive([gone])).rejects.toThrow('ENOENT');
  });

  it('switches to 64-bit sizes and offsets past 4 GB', async () => {
    const part = Buffer.alloc(64 * 1024 * 1024);
    const size = part.length * 64;
    pretend.set('large', function* () {
      for (let index = 0; index < 64; index += 1) yield part;
    });
    pretend.set('small', () => [Buffer.from('after')]);
    const written: Buffer[] = [];
    let offset = 0;
    let second = 0;
    for await (const chunk of zipChunks([
      { name: 'large.bin', path: 'large', size, date: new Date() },
      { name: 'after.txt', path: 'small', size: 5, date: new Date() },
    ])) {
      if (chunk.length >= 30 && chunk.readUInt32LE(0) === 0x04034b50) second = offset;
      offset += chunk.length;
      if (chunk.length !== part.length) written.push(chunk);
    }
    const [local, descriptor] = written;
    expect(local.readUInt32LE(18)).toBe(0xffffffff);
    expect(descriptor.readBigUInt64LE(16)).toBe(BigInt(size));
    const [directory, end] = written.slice(-2);
    const nameEnd = 46 + 'large.bin'.length;
    expect(directory.readUInt32LE(24)).toBe(0xffffffff);
    expect(directory.readBigUInt64LE(nameEnd + 4)).toBe(BigInt(size));
    // The second file: a normal size, but its place in the archive needs 64 bits.
    const next = nameEnd + 20;
    expect(directory.readUInt32LE(next + 24)).toBe(5);
    expect(directory.readUInt32LE(next + 42)).toBe(0xffffffff);
    expect(directory.readBigUInt64LE(next + 46 + 'after.txt'.length + 4)).toBe(BigInt(second));
    expect(end.readUInt32LE(0)).toBe(0x06064b50);
    expect(end.readBigUInt64LE(48)).toBe(BigInt(offset - end.length - directory.length));
  });

  it('counts more files than the short count can hold', async () => {
    pretend.set('empty', () => []);
    const file = { name: 'a', path: 'empty', size: 0, date: new Date() };
    let end: Buffer = Buffer.alloc(0);
    for await (const chunk of zipChunks(Array.from({ length: 70_000 }, () => file))) end = chunk;
    expect(end.readBigUInt64LE(32)).toBe(70_000n);
    expect(end.readUInt16LE(76 + 10)).toBe(0xffff);
  });

  it('keeps dates inside what the format can hold', async () => {
    const old = { ...(await entry('old.txt', 'x')), date: new Date(1955, 0, 2) };
    expect(read(await archive([old]))[0].year).toBe(1980);
  });
});

describe('names inside an archive', () => {
  it('replaces what Windows refuses and never leaves a folder path', () => {
    expect(safeFileName('../a:b?.jpg')).toBe('.._a_b_.jpg');
    expect(safeFileName('trailing. ')).toBe('trailing');
    expect(safeFileName('..')).toBe('_');
    expect(safeFileName('CON.txt')).toBe('_CON.txt');
    expect(safeFileName('Concert.txt')).toBe('Concert.txt');
  });
  it('keeps files that share a name, ignoring case', () => {
    const name = uniqueNames();
    expect(
      [
        'photo.jpg',
        'Photo.JPG',
        'photo (2).jpg',
        'photo.jpg',
        'README',
        'readme',
        '.env',
        '.env',
      ].map(name),
    ).toEqual([
      'photo.jpg',
      'Photo (2).JPG',
      'photo (2) (2).jpg',
      'photo (3).jpg',
      'README',
      'readme (2)',
      '.env',
      '.env (2)',
    ]);
  });
  it('stays quick with 10,000 files of the same name', () => {
    const name = uniqueNames();
    const names = Array.from({ length: 10_000 }, () => name('image.jpg'));
    expect(new Set(names).size).toBe(10_000);
    expect(names.at(-1)).toBe('image (10000).jpg');
  });
});

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryFile } from '@/types/library';

const findMany = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db/prisma', () => ({ prisma: { media: { findMany } } }));
import { getMediaStorageDir } from '@/lib/server/storagePaths';
import { withTextStarts } from '@/lib/server/medias/textStarts';

let root: string;
let uploads: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'pixb-text-starts-'));
  vi.stubEnv('STORAGE_PATH', root);
  uploads = await getMediaStorageDir();
  await mkdir(uploads, { recursive: true });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  await rm(root, { recursive: true, force: true });
});

const file = (id: string, mime: string) => ({ id, mime }) as LibraryFile;
async function store(id: bigint, content: string | Uint8Array) {
  const file_data = path.join(uploads, `${id}`);
  await writeFile(file_data, content);
  return { id, file_data };
}

it('adds the first lines to the text files of a page, and to nothing else', async () => {
  findMany.mockResolvedValue([
    await store(1n, `Packing list\n${'socks\n'.repeat(1000)}`),
    await store(2n, '{ "a": 1 }'),
    await store(3n, ''),
  ]);
  const photo = file('4', 'image/png');
  const files = await withTextStarts(7n, [
    file('1', 'text/plain'),
    photo,
    file('2', 'application/json'),
    file('3', 'text/plain'),
  ]);
  expect(files).toEqual([
    { id: '1', mime: 'text/plain', textStart: `Packing list\n${'socks\n'.repeat(15)}`.trimEnd() },
    photo,
    { id: '2', mime: 'application/json', textStart: '{ "a": 1 }' },
    { id: '3', mime: 'text/plain', textStart: '' },
  ]);
  // Only the owner's own files, and only as many as the page has.
  expect(findMany).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ where: { id: { in: [1n, 2n, 3n] }, user_id: 7n }, take: 3 }),
  );
});

it('asks for nothing when a page has no text files', async () => {
  const files = [file('1', 'image/png'), file('2', 'application/pdf')];
  expect(await withTextStarts(7n, files)).toBe(files);
  expect(findMany).not.toHaveBeenCalled();
});

it('leaves a file it cannot read to its tile, and keeps the others', async () => {
  const outside = path.join(root, 'secret.txt');
  await writeFile(outside, 'Secret');
  findMany.mockResolvedValue([
    { id: 1n, file_data: path.join(uploads, 'missing') },
    { id: 2n, file_data: outside },
    await store(3n, 'Notes'),
  ]);
  const files = ['1', '2', '3'].map((id) => file(id, 'text/plain'));
  expect(await withTextStarts(7n, files)).toEqual([
    files[0],
    files[1],
    { ...files[2], textStart: 'Notes' },
  ]);
  findMany.mockRejectedValue(new Error('Database unavailable'));
  expect(await withTextStarts(7n, files)).toEqual(files);
});

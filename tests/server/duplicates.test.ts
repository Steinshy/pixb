import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  db: { media: { groupBy: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() } },
  auth: vi.fn(),
  warn: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: state.db }));
vi.mock('@/lib/server/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: state.warn },
}));
vi.mock('@/lib/server/library', async (original) => ({
  ...(await original<typeof import('@/lib/server/library')>()),
  libraryAuth: state.auth,
}));
import { POST } from '@/app/api/v1/medias/duplicates/route';
import { fillContentHashes, readContentHash } from '@/lib/server/medias/contentHash';

const hash = 'a'.repeat(64);
const media = (id: bigint, size: bigint) => ({
  id,
  uid: `uid${id}`,
  filename: 'boat.jpg',
  mime_type: 'image/jpeg',
  size,
  created_at: new Date(0),
  timeline_at: new Date(0),
  collections: [],
});
const ask = (body: unknown) =>
  POST(
    new Request('http://localhost/api/v1/medias/duplicates', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({}) } as never,
  );

beforeEach(() => {
  vi.resetAllMocks();
  state.auth.mockResolvedValue({ id: 7n });
  state.db.media.groupBy.mockResolvedValue([]);
  state.db.media.findMany.mockResolvedValue([]);
});

describe('finding files already in the library', () => {
  it('answers in the order asked, by size alone or by exact contents', async () => {
    state.db.media.groupBy.mockImplementation(async ({ by }: { by: string[] }) =>
      by.includes('content_hash')
        ? [{ size: 20n, content_hash: hash, _min: { id: 2n } }]
        : [{ size: 10n, _min: { id: 1n } }],
    );
    state.db.media.findMany.mockResolvedValue([media(2n, 20n), media(1n, 10n)]);
    const response = await ask({
      files: [{ size: 99 }, { size: 10 }, { size: 20, hash }, { size: 20, hash: 'b'.repeat(64) }],
    });
    expect(response.status).toBe(200);
    const { matches } = await response.json();
    expect(matches.map((file: { id: string } | null) => file?.id ?? null)).toEqual([
      null,
      '1',
      '2',
      null,
    ]);
  });

  it('answers with the photo when the clip of a Live Photo is added again', async () => {
    state.db.media.groupBy.mockResolvedValue([{ size: 20n, content_hash: hash, _min: { id: 2n } }]);
    state.db.media.findMany.mockResolvedValue([{ ...media(2n, 20n), live_photo: media(1n, 10n) }]);
    const { matches } = await (await ask({ files: [{ size: 20, hash }] })).json();
    expect(matches).toMatchObject([{ id: '1' }]);
  });

  it('looks only at files of this person that are not deleted', async () => {
    await ask({ files: [{ size: 10 }, { size: 20, hash }] });
    expect(state.db.media.groupBy).toHaveBeenCalledTimes(2);
    for (const [query] of state.db.media.groupBy.mock.calls)
      expect(query.where).toMatchObject({ user_id: 7n, deleted_at: null });
    expect(state.db.media.findMany).not.toHaveBeenCalled();
  });

  it('compares no sizes when every file comes with its contents', async () => {
    await ask({ files: [{ size: 20, hash }] });
    expect(state.db.media.groupBy).toHaveBeenCalledOnce();
    expect(state.db.media.groupBy.mock.calls[0][0].by).toEqual(['size', 'content_hash']);
  });

  it('counts a file deleted between both lookups as new', async () => {
    state.db.media.groupBy.mockResolvedValue([{ size: 10n, _min: { id: 1n } }]);
    expect(await (await ask({ files: [{ size: 10 }] })).json()).toEqual({ matches: [null] });
  });

  it.each([
    ['no JSON', 'nope'],
    ['no files', { files: [] }],
    ['too many files', { files: Array.from({ length: 201 }, () => ({ size: 1 })) }],
    ['an empty file', { files: [{ size: 0 }] }],
    ['a size as text', { files: [{ size: '10' }] }],
    ['no file at all', { files: [null] }],
    ['a malformed hash', { files: [{ size: 10, hash: 'XYZ' }] }],
    ['an empty hash', { files: [{ size: 10, hash: '' }] }],
  ])('refuses %s', async (_, body) => {
    expect((await ask(body)).status).toBe(422);
    expect(state.db.media.groupBy).not.toHaveBeenCalled();
  });
});

describe('reading file contents', () => {
  let folder = '';
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'pixb-hash-'));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('hashes the whole file, and gives up quietly on one it cannot read', async () => {
    const contents = Buffer.alloc(300_000, 'pixb');
    await writeFile(path.join(folder, 'a'), contents);
    expect(await readContentHash(path.join(folder, 'a'))).toBe(
      createHash('sha256').update(contents).digest('hex'),
    );
    expect(await readContentHash(path.join(folder, 'missing'))).toBeNull();
    expect(state.warn).toHaveBeenCalledOnce();
  });

  it('fills older files in, moving past unreadable ones', async () => {
    await writeFile(path.join(folder, 'b'), 'b');
    const rows = [
      { id: 1n, file_data: path.join(folder, 'missing') },
      { id: 2n, file_data: path.join(folder, 'b') },
    ];
    state.db.media.findMany.mockImplementation(async ({ where }) =>
      rows.filter((row) => row.id > where.id.gt),
    );
    state.db.media.updateMany.mockResolvedValue({ count: 1 });
    expect(await fillContentHashes({ stopping: () => false, assertLock: () => {} })).toBe(true);
    expect(state.db.media.updateMany.mock.calls).toEqual([
      [
        {
          where: { id: 2n },
          data: { content_hash: createHash('sha256').update('b').digest('hex') },
        },
      ],
    ]);
  });

  it('stops for a shutdown or when its time is up, and says files are left', async () => {
    await writeFile(path.join(folder, 'c'), 'c');
    state.db.media.findMany.mockResolvedValue([{ id: 1n, file_data: path.join(folder, 'c') }]);
    state.db.media.updateMany.mockResolvedValue({ count: 1 });
    let stop = false;
    const lock = vi.fn(() => {
      if (lock.mock.calls.length === 2) stop = true;
    });
    expect(await fillContentHashes({ stopping: () => stop, assertLock: lock })).toBe(false);
    expect(state.db.media.updateMany).not.toHaveBeenCalled();

    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValueOnce(0).mockReturnValue(5 * 60_000);
    expect(await fillContentHashes({ stopping: () => false, assertLock: () => {} })).toBe(false);
    clock.mockRestore();
    expect(state.db.media.updateMany).not.toHaveBeenCalled();
  });
});

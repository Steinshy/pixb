import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ServerOptions } from '@tus/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BYTES_IN_GB_NUM } from '@/lib/server/medias/quota';

// The real upload folder, on a temporary directory; the server only hands over its hooks.
const state = vi.hoisted(() => ({
  dir: '',
  quota: 1,
  options: null as ServerOptions | null,
  saved: [] as string[],
  findMany: vi.fn(),
}));
vi.mock('@tus/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tus/server')>()),
  Server: class {
    constructor(options: ServerOptions) {
      state.options = options;
    }
  },
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: { media: { findMany: state.findMany } } }));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromCookieHeader: async () => ({
    user: { id: 1n, role: 0, quota: state.quota, cached_quota_used: 0n },
    session: {},
  }),
}));
vi.mock('@/lib/server/instance', () => ({
  getInstanceSettings: async () => ({ maxUploadSize: 0 }),
}));
vi.mock('@/lib/server/storagePaths', () => ({ getTusStorageDir: async () => state.dir }));
vi.mock('@/lib/server/storageStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/storageStatus')>()),
  assertStorageCapacity: vi.fn(async () => {}),
}));
vi.mock('@/lib/server/medias/storage', () => ({ runFfprobe: vi.fn() }));
vi.mock('@/lib/server/medias/create', () => ({ createMediaFromPath: vi.fn() }));

const HALF = BYTES_IN_GB_NUM / 2;
let root = '';

async function unfinished(id: string, size: unknown, owner = '1') {
  await writeFile(path.join(state.dir, id), '');
  await writeFile(
    path.join(state.dir, `${id}.json`),
    JSON.stringify({ id, size, offset: 0, metadata: { pixb_owner: owner } }),
  );
}

async function create(size: number) {
  await (await import('@/lib/server/tusServer')).getTusServer();
  return state.options!.onUploadCreate!(new Request('http://local/files'), {
    size,
    metadata: {},
  } as never);
}

beforeEach(async () => {
  vi.resetModules();
  root = await mkdtemp(path.join(os.tmpdir(), 'pixb-pending-'));
  state.dir = root;
  state.quota = 1;
  state.saved = [];
  state.findMany
    .mockReset()
    .mockImplementation(async () => state.saved.map((upload_id) => ({ upload_id })));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('the storage limit and unfinished uploads', () => {
  it('counts what the other unfinished uploads will take', async () => {
    await unfinished('first', HALF);
    await expect(create(HALF)).resolves.toBeTruthy();
    await expect(create(HALF + 1)).rejects.toMatchObject({
      status_code: 400,
      body: 'Quota exceeded',
    });
  });

  it('skips uploads of others, saved, removed or unreadable ones', async () => {
    await unfinished('other', HALF, '2');
    await unfinished('saved', HALF);
    await unfinished('gone', HALF);
    await unfinished('odd', 'large');
    await unlink(path.join(state.dir, 'gone'));
    await writeFile(path.join(state.dir, 'broken.json'), '{');
    await writeFile(path.join(state.dir, 'finalize-copy'), 'staging');
    state.saved = ['saved'];
    await expect(create(BYTES_IN_GB_NUM)).resolves.toBeTruthy();
  });

  it('does not read the folder for a member without a limit', async () => {
    state.quota = 0;
    await unfinished('first', BYTES_IN_GB_NUM);
    await expect(create(BYTES_IN_GB_NUM)).resolves.toBeTruthy();
    expect(state.findMany).not.toHaveBeenCalled();
  });

  it('works before the upload folder exists', async () => {
    const { memberTusUploads } = await import('@/lib/server/tusStorage');
    state.dir = path.join(root, 'missing');
    await expect(memberTusUploads('1')).resolves.toEqual([]);
    state.dir = path.join(root, 'file');
    await writeFile(state.dir, '');
    await expect(memberTusUploads('1')).rejects.toMatchObject({ code: 'ENOTDIR' });
  });
});

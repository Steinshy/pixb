import { copyFile, mkdtemp, readdir, readFile, rm, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real TUS server and file store on a temporary folder; only the database, the session and
// the library side of saving a file are stand-ins.
type Row = {
  id: bigint;
  user_id: bigint;
  upload_id: string;
  size: bigint;
  deleted_at: Date | null;
};
const state = vi.hoisted(() => ({ dir: '', user: 1n, rows: [] as unknown[], create: vi.fn() }));
const rows = state.rows as Row[];
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    media: {
      findUnique: async ({ where }: { where: { upload_id: string } }) =>
        rows.find((row) => row.upload_id === where.upload_id) ?? null,
      findFirst: async ({ where }: { where: { upload_id: string } }) =>
        rows.find((row) => row.upload_id === where.upload_id && !row.deleted_at) ?? null,
    },
  },
}));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromCookieHeader: async () => ({
    user: { id: state.user, role: 0, quota: 0 },
    session: {},
  }),
}));
vi.mock('@/lib/server/instance', () => ({ getInstanceSettings: async () => ({}) }));
vi.mock('@/lib/server/storagePaths', () => ({ getTusStorageDir: async () => state.dir }));
vi.mock('@/lib/server/tusStorage', () => ({
  ensureTusUploadDir: vi.fn(),
  getTusUploadPath: async (id: string) => path.join(state.dir, id),
}));
vi.mock('@/lib/server/storageStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/storageStatus')>()),
  assertStorageCapacity: vi.fn(async () => {}),
}));
vi.mock('@/lib/server/tusActivity', () => ({
  withTusActivity: (request: Request, handle: (request: Request) => Promise<Response>) =>
    handle(request),
}));
vi.mock('@/lib/server/medias/storage', () => ({ runFfprobe: vi.fn() }));
vi.mock('@/lib/server/medias/quota', () => ({ checkUserQuotaSnapshot: () => null }));
vi.mock('@/lib/server/medias/create', () => ({ createMediaFromPath: state.create }));

const CONTENT = 'the whole photo';
const saved = () => path.join(state.dir, '..', `${path.basename(state.dir)}-library`);
// Like the library: the file moves in, and `upload_id` is unique.
async function save(
  owner: { id: bigint },
  source: string,
  _name: string,
  _mime: string,
  o: { uploadId: string },
) {
  const size = (await readFile(source)).length;
  await copyFile(source, saved());
  await unlink(source);
  if (rows.some((row) => row.upload_id === o.uploadId)) throw new Error('Unique constraint failed');
  const data = {
    id: BigInt(rows.length + 7),
    user_id: owner.id,
    upload_id: o.uploadId,
    size: BigInt(size),
    deleted_at: null,
  };
  rows.push(data);
  return { data };
}
async function call(
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: string,
) {
  const route = await import('@/app/files/[[...tus]]/route');
  return route[method as 'HEAD'](
    new Request(url, { method, headers: { 'Tus-Resumable': '1.0.0', ...headers }, body }),
  );
}
const start = async () => {
  const response = await call('POST', 'http://local/files', {
    'Upload-Length': String(CONTENT.length),
  });
  expect(response.status).toBe(201);
  return response.headers.get('Location')!;
};
const send = (url: string, body = CONTENT, offset = 0) =>
  call(
    'PATCH',
    url,
    { 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
    body,
  );
const uploads = () => readdir(state.dir);

beforeEach(async () => {
  vi.resetModules();
  state.dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-tus-'));
  state.user = 1n;
  rows.length = 0;
  state.create.mockReset().mockImplementation(save);
});
afterEach(async () => {
  if (!path.basename(state.dir).startsWith('pixb-tus-')) throw Error('Unsafe cleanup');
  await rm(state.dir, { recursive: true, force: true });
  await rm(saved(), { force: true });
});

describe('an upload whose file is saved', () => {
  it('leaves nothing behind in the upload folder', async () => {
    const response = await send(await start());
    expect(response.status).toBe(204);
    expect(response.headers.get('X-Pixb-File')).toBe('7');
    expect(await uploads()).toEqual([]);
  });

  it('still answers as complete to a client that lost the last response', async () => {
    const url = await start();
    await send(url);
    const response = await call('HEAD', url);
    expect(response.status).toBe(200);
    expect(response.headers.get('Upload-Offset')).toBe(String(CONTENT.length));
    expect(response.headers.get('Upload-Length')).toBe(String(CONTENT.length));
    expect(response.headers.get('X-Pixb-File')).toBe('7');
    expect(rows).toHaveLength(1);
  });

  it('is not found for another account, or once its file is deleted', async () => {
    const url = await start();
    await send(url);
    state.user = 2n;
    const other = await call('HEAD', url);
    expect(other.status).toBe(404);
    expect(other.headers.has('X-Pixb-File')).toBe(false);
    state.user = 1n;
    rows[0].deleted_at = new Date();
    expect((await call('HEAD', url)).status).toBe(404);
  });

  it('asks a late chunk to check again instead of reporting broken storage', async () => {
    const url = await start();
    await send(url);
    expect((await send(url)).status).toBe(409);
    expect((await send(url, '', CONTENT.length)).status).toBe(409);
    expect(rows).toHaveLength(1);
  });

  it('keeps its library file when the client ends the upload', async () => {
    const url = await start();
    await send(url);
    expect((await call('DELETE', url)).status).toBe(404);
    expect(rows).toHaveLength(1);
    expect(await readFile(saved(), 'utf8')).toBe(CONTENT);
  });

  it('counts as complete when only its description was left behind', async () => {
    const url = await start();
    const id = url.split('/').pop()!;
    const description = (await uploads()).find((name) => name !== id)!;
    await copyFile(path.join(state.dir, description), saved());
    await send(url);
    await copyFile(saved(), path.join(state.dir, description));
    expect((await call('HEAD', url)).status).toBe(200);
  });
});

describe('an upload whose file is not saved yet', () => {
  it('reports a half-sent upload as it is, without a file', async () => {
    const url = await start();
    await send(url, CONTENT.slice(0, 5));
    const response = await call('HEAD', url);
    expect(response.headers.get('Upload-Offset')).toBe('5');
    expect(response.headers.has('X-Pixb-File')).toBe(false);
    expect((await send(url, CONTENT.slice(5), 5)).headers.get('X-Pixb-File')).toBe('7');
    expect(await readFile(saved(), 'utf8')).toBe(CONTENT);
  });

  it('keeps the source when saving fails, and saves it on the next request', async () => {
    const url = await start();
    state.create.mockResolvedValueOnce({ error: { status: 400, message: 'Quota exceeded' } });
    expect((await send(url)).status).toBe(400);
    expect(await uploads()).toContain(url.split('/').pop());
    const response = await call('HEAD', url);
    expect(response.headers.get('X-Pixb-File')).toBe('7');
    expect(await uploads()).toEqual([]);
  });

  it('gives one file, and no error, when two requests finish it at once', async () => {
    const url = await start();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const saving = new Promise<void>((resolve) => (reached = resolve));
    state.create.mockImplementationOnce(async (...args: Parameters<typeof save>) => {
      reached();
      await held;
      return save(...args);
    });
    const patch = send(url);
    await saving;
    const head = await call('HEAD', url);
    release();
    const finished = await patch;
    expect([head.status, finished.status]).toEqual([200, 204]);
    expect(head.headers.get('X-Pixb-File')).toBe('7');
    expect(finished.headers.get('X-Pixb-File')).toBe('7');
    expect(rows).toHaveLength(1);
    expect(await uploads()).toEqual([]);
  });
});

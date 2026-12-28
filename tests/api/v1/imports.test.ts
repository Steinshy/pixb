import { Prisma } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeImmich, type FakeImmich } from '../../server/imports/fakeImmich';

const db = vi.hoisted(() => ({
  import: {
    findUnique: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  $transaction: vi.fn(async (steps: Promise<unknown>[]) => Promise.all(steps)),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
const auth = vi.hoisted(() => ({ getAuthFromRequest: vi.fn() }));
vi.mock('@/lib/server/auth', () => auth);
const settings = vi.hoisted(() => ({ immichUrl: '' }));
vi.mock('@/lib/server/instance', () => ({ getInstanceSettings: async () => settings }));
const wake = vi.hoisted(() => vi.fn());
const drop = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server/imports/worker', () => ({ wakeImports: wake, dropImport: drop }));

import { DELETE, GET, POST } from '@/app/api/v1/imports/route';
import { POST as CHECK } from '@/app/api/v1/imports/check/route';
import { decrypt } from '@/lib/server/encryption';

let server: FakeImmich;
let userId = 0n;
const row = (fields: object = {}) => ({
  id: 5n,
  user_id: userId,
  source: 'immich',
  state: 'running',
  address: 'http://private.example.com',
  secret: 'encrypted',
  cursor: {},
  total: 0,
  added: 0,
  existing: 0,
  failed: 0,
  problems: [],
  error: null,
  attempts: 0,
  lease_id: null,
  created_at: new Date('2026-12-24T10:00:00Z'),
  ...fields,
});
const ask = (body?: unknown, method = 'POST') =>
  new Request('http://localhost/api/v1/imports', {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const mine = { source: 'immich', key: 'my-key' };

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv('ENCRYPTION_KEY', 'a-made-up-key-of-at-least-32-characters');
  server = await fakeImmich();
  settings.immichUrl = server.address;
  // Everyone has their own number of tries.
  userId++;
  auth.getAuthFromRequest.mockResolvedValue({ user: { id: userId, role: 0 }, session: { id: 1n } });
  db.import.create.mockImplementation(async ({ data }) => row(data));
  db.import.findUnique.mockResolvedValue(null);
  db.import.updateMany.mockResolvedValue({ count: 0 });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
});

describe('who may import', () => {
  it('needs a signed-in person, not an API key', async () => {
    auth.getAuthFromRequest.mockResolvedValue(null);
    for (const route of [GET, POST, DELETE, CHECK])
      expect((await route(ask(mine))).status).toBe(401);
    expect(server.requests).toEqual([]);
  });
  it('offers nothing in the demo', async () => {
    vi.stubEnv('DEMO_ACCOUNT', 'demo');
    expect(await (await GET(ask(undefined, 'GET'))).json()).toEqual({
      immichUrl: '',
      import: null,
    });
    for (const route of [POST, CHECK]) expect((await route(ask(mine))).status).toBe(403);
    expect(server.requests).toEqual([]);
  });
});

describe('checking a key', () => {
  it('tells what it gives access to and stores nothing', async () => {
    server.albums = [{ id: '1', albumName: 'Summer', assets: [] }];
    const response = await CHECK(ask({ source: 'immich', key: ' my-key ' }));
    expect(await response.json()).toEqual({ version: '4.0.1', albums: 1, bytesUsed: 1234 });
    expect(server.requests[0].key).toBe('my-key');
    expect(db.import.create).not.toHaveBeenCalled();
  });
  it.each([
    [undefined, 'source'],
    [{ source: 'other', key: 'k' }, 'source'],
    [{ source: 'immich' }, 'key'],
    [{ source: 'immich', key: ' ' }, 'key'],
    [{ ...mine, address: 'http://elsewhere.example.com' }, 'address'],
  ])('refuses %j without calling anyone', async (body, field) => {
    for (const route of [POST, CHECK]) {
      const response = await route(ask(body));
      expect(response.status).toBe(422);
      expect(Object.keys((await response.json()).items)).toEqual([field]);
    }
    expect(server.requests).toEqual([]);
  });
  it('says so when no address is set', async () => {
    settings.immichUrl = '';
    expect((await CHECK(ask(mine))).status).toBe(404);
  });
  it('names what went wrong without showing the key or what Immich wrote', async () => {
    server.permissions = ['asset.read'];
    let response = await CHECK(ask(mine));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      message: 'Immich could not be used',
      code: 'permissionMissing',
      items: { permission: ['asset.download'] },
    });
    server.permissions = ['all'];
    for (const [status, code] of [
      [401, 'keyRefused'],
      [404, 'unreachable'],
      [500, 'unreachable'],
    ] as const) {
      server.intercept = (url, answer) =>
        url.startsWith('/api/albums') ? answer.writeHead(status).end('private text') : false;
      response = await CHECK(ask(mine));
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ message: 'Immich could not be used', code });
    }
  });
  it('allows ten tries', async () => {
    server.intercept = (_url, answer) => answer.writeHead(401).end();
    for (let attempt = 0; attempt < 10; attempt++)
      expect((await CHECK(ask(mine))).status).toBe(422);
    expect((await CHECK(ask(mine))).status).toBe(429);
    expect(server.requests).toHaveLength(10);
  });
  it('blames nobody when the person leaves before Immich answered', async () => {
    const leave = (at: string) => {
      const page = new AbortController();
      server.intercept = (url) => (url.startsWith(at) ? page.abort() : false);
      const { url, method } = ask();
      return new Request(url, { method, body: JSON.stringify(mine), signal: page.signal });
    };
    for (const at of ['/api/server/version', '/api/albums'])
      await expect(CHECK(leave(at))).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('lets an unexpected failure through', async () => {
    auth.getAuthFromRequest.mockRejectedValue(new Error('database'));
    await expect(CHECK(ask(mine))).rejects.toThrow('database');
  });
});

describe('starting, following and ending an import', () => {
  it('stores the key encrypted and never sends it back', async () => {
    const response = await POST(ask(mine));
    expect(response.status).toBe(201);
    const text = await response.text();
    expect(JSON.parse(text).import).toEqual({
      source: 'immich',
      state: 'running',
      phase: 'counting',
      waiting: 'turn',
      counts: { total: 0, added: 0, existing: 0, failed: 0 },
      problems: [],
      error: null,
      missingBytes: 0,
      unsettled: false,
      startedAt: '2026-12-24T10:00:00.000Z',
    });
    const { data } = db.import.create.mock.calls[0][0];
    expect(data).toMatchObject({ user_id: userId, source: 'immich', address: server.address });
    expect(decrypt(data.secret)).toBe('my-key');
    expect(text).not.toContain(data.secret);
    expect(text).not.toMatch(/my-key|address|secret/);
    expect(db.import.deleteMany).toHaveBeenCalledWith({
      where: { user_id: userId, state: { not: 'running' } },
    });
    expect(wake).toHaveBeenCalled();
  });
  it('refuses a second one while the first runs, and stores no key Immich refuses', async () => {
    db.import.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('taken', { code: 'P2002', clientVersion: '7' }),
    );
    const response = await POST(ask(mine));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'importRunning' });
    db.import.create.mockRejectedValueOnce(new Error('database'));
    await expect(POST(ask(mine))).rejects.toThrow('database');
    expect(wake).not.toHaveBeenCalled();
    db.import.create.mockClear();
    server.version.major = 1;
    expect(await (await POST(ask(mine))).json()).toMatchObject({ code: 'unsupportedVersion' });
    expect(db.import.create).not.toHaveBeenCalled();
  });
  it('shows how far it is', async () => {
    db.import.findUnique.mockResolvedValue(
      row({
        state: 'failed',
        error: 'quotaExceeded',
        total: 9,
        added: 4,
        existing: 2,
        failed: 1,
        problems: [{ name: 'a.jpg', reason: 'tooLarge' }],
        cursor: { phase: 'files', missing: 12, unsettled: true, counts: {} },
      }),
    );
    expect(await (await GET(ask(undefined, 'GET'))).json()).toEqual({
      immichUrl: server.address,
      import: {
        source: 'immich',
        state: 'failed',
        phase: 'files',
        waiting: null,
        counts: { total: 9, added: 4, existing: 2, failed: 1 },
        problems: [{ name: 'a.jpg', reason: 'tooLarge' }],
        error: 'quotaExceeded',
        missingBytes: 12,
        unsettled: true,
        startedAt: '2026-12-24T10:00:00.000Z',
      },
    });
  });
  it('tells an import at work from one that waits', async () => {
    const waiting = async (fields: object) => {
      db.import.findUnique.mockResolvedValueOnce(row(fields));
      return (await (await GET(ask(undefined, 'GET'))).json()).import.waiting;
    };
    expect(await waiting({ attempts: 1, lease_id: 'lease' })).toBeNull();
    expect(await waiting({ attempts: 1 })).toBe('retry');
  });
  it('cancels a running one and forgets its key, or clears a finished one', async () => {
    db.import.updateMany.mockResolvedValueOnce({ count: 1 });
    db.import.findUnique.mockResolvedValueOnce(row({ state: 'cancelled' }));
    const response = await DELETE(ask(undefined, 'DELETE'));
    expect((await response.json()).import.state).toBe('cancelled');
    expect(db.import.updateMany).toHaveBeenCalledWith({
      where: { user_id: userId, state: 'running' },
      data: {
        state: 'cancelled',
        secret: null,
        lease_id: null,
        locked_until: null,
        finished_at: expect.any(Date),
      },
    });
    expect(drop).toHaveBeenCalledExactlyOnceWith(userId);
    expect(db.import.deleteMany).not.toHaveBeenCalled();
    expect((await (await DELETE(ask(undefined, 'DELETE'))).json()).import).toBeNull();
    expect(db.import.deleteMany).toHaveBeenCalledWith({ where: { user_id: userId } });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: { id: 10n } as { id: bigint } | null,
  scopes: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  deleteMany: vi.fn(),
  disk: vi.fn(),
  cache: vi.fn(),
  warn: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    media: {
      findMany: state.findMany,
      updateMany: state.updateMany,
      deleteMany: state.deleteMany,
    },
  },
}));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromRequest: async () => null,
  getApiKeyFromRequest: async () => state.user && { user: state.user, apiKey: { id: 1n } },
  apiKeyHasScope: state.scopes,
}));
vi.mock('@/lib/server/demo', () => ({ demoBrowseOnly: () => false }));
vi.mock('@/lib/server/logger', () => ({ logger: { warn: state.warn, error: vi.fn() } }));
vi.mock('@/lib/server/medias/storage', () => ({ deleteMediaFiles: state.disk }));
vi.mock('@/lib/server/medias/cache', () => ({ rebuildUserCache: state.cache }));

import { DELETE, POST } from '@/app/api/v1/medias/deleted/route';
import { DELETE as deleteSeveral } from '@/app/api/v1/medias/route';
import { removeExpiredFiles } from '@/lib/server/deletedFiles';

const row = (id: bigint, user_id = 10n) => ({ id, user_id, file_data: `/storage/${id}` });
const call = (handler: typeof POST, body: unknown) =>
  handler(new Request('http://local', { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({}),
  });

beforeEach(() => {
  vi.resetAllMocks();
  state.user = { id: 10n };
  state.scopes.mockReturnValue(true);
  state.findMany.mockResolvedValue([]);
  state.updateMany.mockResolvedValue({ count: 2 });
  state.deleteMany.mockResolvedValue({ count: 1 });
  state.disk.mockResolvedValue(undefined);
});

describe('deleting several', () => {
  it('hides only the caller’s own files that are still there', async () => {
    const response = await call(deleteSeveral, { ids: ['1', '2', '2'] });
    expect(await response.json()).toEqual({ count: 2 });
    expect(state.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1n, 2n] }, user_id: 10n, deleted_at: null, live_photo_id: null },
      data: { deleted_at: expect.any(Date) },
    });
    expect(state.deleteMany).not.toHaveBeenCalled();
    expect(state.disk).not.toHaveBeenCalled();
  });
  it('says so when none of them is there', async () => {
    state.updateMany.mockResolvedValue({ count: 0 });
    expect((await call(deleteSeveral, { ids: ['1'] })).status).toBe(404);
  });
});

describe('restoring', () => {
  it('brings back only the caller’s own deleted files', async () => {
    const response = await call(POST, { ids: ['1', '2', '2'] });
    expect(await response.json()).toEqual({ count: 2 });
    expect(state.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1n, 2n] }, user_id: 10n, deleted_at: { not: null }, live_photo_id: null },
      data: { deleted_at: null },
    });
  });
  it('says so when there is nothing left to restore', async () => {
    state.updateMany.mockResolvedValue({ count: 0 });
    expect((await call(POST, { ids: ['1'] })).status).toBe(404);
  });
});

describe('deleting now', () => {
  it('removes the record before the file, then updates the storage used', async () => {
    state.findMany.mockResolvedValueOnce([row(1n), row(2n)]);
    const response = await call(DELETE, { ids: ['1', '2'] });
    expect(await response.json()).toEqual({ count: 2 });
    const owned = {
      AND: [
        { id: { in: [1n, 2n] }, user_id: 10n },
        { deleted_at: { not: null }, live_photo_id: null },
      ],
    };
    expect(state.findMany.mock.calls[0][0].where).toMatchObject(owned);
    expect(state.deleteMany).toHaveBeenNthCalledWith(1, { where: { ...owned, id: 1n } });
    expect(state.disk.mock.calls).toEqual([['/storage/1'], ['/storage/2']]);
    expect(state.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      state.disk.mock.invocationCallOrder[0],
    );
    expect(state.cache.mock.calls).toEqual([[10n]]);
  });
  it('removes a Live Photo with its clip, as one file', async () => {
    state.findMany.mockResolvedValueOnce([
      { ...row(1n), live_clip: { file_data: '/storage/1-clip' } },
    ]);
    state.deleteMany.mockResolvedValue({ count: 2 });
    expect(await (await call(DELETE, { ids: ['1'] })).json()).toEqual({ count: 1 });
    // Both conditions are the photo's own: restored meanwhile, neither file goes.
    const [photo, clip] = state.deleteMany.mock.calls[0][0].where.OR;
    expect(photo).toMatchObject({ id: 1n });
    expect(clip).toEqual({ live_photo: { is: photo } });
    expect(state.disk.mock.calls).toEqual([['/storage/1'], ['/storage/1-clip']]);
  });
  it('keeps a file restored in the meantime', async () => {
    state.findMany.mockResolvedValueOnce([row(1n)]);
    state.deleteMany.mockResolvedValue({ count: 0 });
    expect((await call(DELETE, { ids: ['1'] })).status).toBe(404);
    expect(state.disk).not.toHaveBeenCalled();
    expect(state.cache).not.toHaveBeenCalled();
  });
  it('carries on when a file cannot be removed from the disk', async () => {
    state.findMany.mockResolvedValueOnce([row(1n), row(2n)]);
    state.disk.mockRejectedValueOnce(new Error('EBUSY'));
    expect(await (await call(DELETE, { ids: ['1', '2'] })).json()).toEqual({ count: 2 });
    expect(state.warn).toHaveBeenCalledTimes(1);
  });
});

it.each([POST, DELETE, deleteSeveral])('checks who asks and what for (%#)', async (handler) => {
  expect((await call(handler, { ids: [] })).status).toBe(422);
  expect((await call(handler, null)).status).toBe(422);
  expect((await call(handler, { ids: Array(201).fill('1') })).status).toBe(422);
  state.scopes.mockImplementation((_key, scope) => scope !== 'delete');
  expect((await call(handler, { ids: ['1'] })).status).toBe(403);
  state.user = null;
  expect((await call(handler, { ids: ['1'] })).status).toBe(401);
  expect(state.updateMany).not.toHaveBeenCalled();
  expect(state.deleteMany).not.toHaveBeenCalled();
});

describe('after 30 days', () => {
  it('removes files batch by batch and updates each owner once', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T00:00:00Z') });
    state.findMany.mockResolvedValueOnce([row(1n), row(2n, 11n)]).mockResolvedValueOnce([row(5n)]);
    expect(await removeExpiredFiles(() => false)).toBe(3);
    vi.useRealTimers();
    expect(state.findMany.mock.calls[0][0].where.AND[0]).toEqual({
      deleted_at: { lt: new Date('2026-12-01T00:00:00Z') },
    });
    expect(state.findMany.mock.calls.map(([query]) => query.where.id)).toEqual([
      { gt: 0n },
      { gt: 2n },
      { gt: 5n },
    ]);
    expect(state.cache.mock.calls).toEqual([[10n], [11n]]);
  });
  it('stops between batches when the server is stopping', async () => {
    expect(await removeExpiredFiles(() => true)).toBe(0);
    expect(state.findMany).not.toHaveBeenCalled();
  });
});

it.each([
  ['deleting several', deleteSeveral],
  ['restoring', POST],
  ['deleting now', DELETE],
])('refuses an unreadable request for %s', async (_, handler) => {
  const response = await handler(new Request('http://local', { method: 'POST', body: '{' }), {
    params: Promise.resolve({}),
  });
  expect(response.status).toBe(422);
  expect(state.updateMany).not.toHaveBeenCalled();
  expect(state.deleteMany).not.toHaveBeenCalled();
});

import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  collection: { count: vi.fn() },
  collectionMedia: { count: vi.fn(), updateMany: vi.fn() },
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  getAuthFromRequest: vi.fn(),
  getApiKeyFromRequest: vi.fn(),
  apiKeyHasScope: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
vi.mock('@/lib/server/auth', () => auth);

import { DELETE, POST } from '@/app/api/v1/collections/[id]/order/route';

const context = { params: Promise.resolve({ id: '3' }) };
const call = (method: 'POST' | 'DELETE', body?: unknown) =>
  (method === 'POST' ? POST : DELETE)(
    new Request('http://pixb.test/api/v1/collections/3/order', {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    context,
  );
/** The statement that numbers the collection, after the lock. */
const numbered = () => db.$executeRaw.mock.calls.filter(([sql]) => sql.join().includes('UPDATE'));

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((work) => work(db));
  db.collection.count.mockResolvedValue(1);
  db.collectionMedia.count.mockImplementation(async ({ where }) => where.media_id.in.length);
  auth.getAuthFromRequest.mockResolvedValue({ user: { id: 10n }, session: { id: 1n } });
});

it.each([{ before: '7' }, { to: 'start' }, { to: 'end' }])(
  'moves files of the collection to %j',
  async (to) => {
    const response = await call('POST', { ids: ['5', '4'], ...to });
    expect(response.status).toBe(200);
    expect(db.collection.count).toHaveBeenCalledWith({ where: { id: 3n, user_id: 10n } });
    expect(numbered()).toHaveLength(1);
    // The order of the request is the order they get.
    expect(numbered()[0]).toContainEqual([5n, 4n]);
  },
);

it.each([
  [{ ids: ['5'] }, 'no place'],
  [{ ids: ['5'], to: 'middle' }, 'an unknown place'],
  [{ ids: ['5'], to: 'end', before: '7' }, 'two places'],
  [{ ids: ['5'], before: 7 }, 'a place that is no ID'],
  [{ ids: ['5'], before: '5' }, 'a place before itself'],
  [{ ids: [], to: 'end' }, 'no files'],
  [null, 'no body'],
])('refuses %j: %s', async (body, _why) => {
  expect((await call('POST', body)).status).toBe(422);
  expect(numbered()).toHaveLength(0);
});

it('moves nothing when a file or the place is not in the collection', async () => {
  db.collectionMedia.count.mockResolvedValue(1);
  expect((await call('POST', { ids: ['5'], before: '7' })).status).toBe(404);
  expect(numbered()).toHaveLength(0);
});

it('goes back to date order', async () => {
  expect((await call('DELETE')).status).toBe(200);
  expect(db.collectionMedia.updateMany).toHaveBeenCalledWith({
    where: { collection_id: 3n, position: { not: null } },
    data: { position: null },
  });
});

it('hides another owner’s collection', async () => {
  db.collection.count.mockResolvedValue(0);
  expect((await call('DELETE')).status).toBe(404);
  expect((await call('POST', { ids: ['5'], to: 'end' })).status).toBe(404);
  expect(db.collectionMedia.updateMany).not.toHaveBeenCalled();
  expect(numbered()).toHaveLength(0);
});

it('needs a key that may write', async () => {
  auth.getAuthFromRequest.mockResolvedValue(null);
  auth.getApiKeyFromRequest.mockResolvedValue({ user: { id: 10n }, apiKey: {} });
  auth.apiKeyHasScope.mockReturnValue(false);
  expect((await call('POST', { ids: ['5'], to: 'end' })).status).toBe(403);
  expect(auth.apiKeyHasScope).toHaveBeenCalledWith(expect.anything(), 'write');
});

it('refuses an unreadable request', async () => {
  const request = new Request('http://pixb.test/order', { method: 'POST', body: '{' });
  expect((await POST(request, context)).status).toBe(422);
  expect(numbered()).toEqual([]);
});

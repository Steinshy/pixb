import { beforeEach, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  auth: vi.fn(),
  library: vi.fn(),
  collections: vi.fn(),
  summary: vi.fn(),
}));
vi.mock('@/lib/server/auth', () => ({ getAuthFromRequest: calls.auth }));
vi.mock('@/lib/server/library', () => ({
  listLibrary: calls.library,
  listCollections: calls.collections,
  collectionSummary: calls.summary,
  libraryId: (value: string) => BigInt(value),
}));
import { getInitialCollections, getInitialLibraryData } from '@/lib/server/libraryInitialData';

beforeEach(() => {
  vi.resetAllMocks();
  calls.auth.mockResolvedValue({ user: { id: 7n }, session: { id: 1n } });
  calls.library.mockResolvedValue({ files: [], total: 0, page: 1, hasMore: false });
  calls.collections.mockResolvedValue({ collections: [], total: 0, page: 1, hasMore: false });
  calls.summary.mockResolvedValue({ id: '42', name: 'Trips' });
});

it('loads only the current authenticated owner and keeps favorites and collection scoping', async () => {
  await getInitialLibraryData({ favorites: true, collectionId: '42' });
  expect(calls.library).toHaveBeenCalledWith(
    7n,
    new URLSearchParams({ favorite: 'true', collection: '42' }),
  );
  // A collection page carries only its own collection, never the whole list.
  expect(calls.summary).toHaveBeenCalledWith(7n, 42n);
  expect(calls.collections).not.toHaveBeenCalled();
  calls.auth.mockResolvedValue({ user: { id: 8n }, session: { id: 2n } });
  expect(await getInitialLibraryData()).toEqual({
    page: { files: [], total: 0, page: 1, hasMore: false },
  });
  expect(calls.library).toHaveBeenLastCalledWith(8n, new URLSearchParams());
  expect(calls.summary).toHaveBeenCalledTimes(1);
  await getInitialCollections();
  expect(calls.collections).toHaveBeenCalledWith(8n);
});

it.each([null, { user: { id: 7n }, session: null }])(
  'never queries private data without a valid session (case %#)',
  async (auth) => {
    calls.auth.mockResolvedValue(auth);
    expect(await getInitialLibraryData()).toBeUndefined();
    expect(await getInitialCollections()).toBeUndefined();
    expect(calls.library).not.toHaveBeenCalled();
    expect(calls.collections).not.toHaveBeenCalled();
  },
);

it('falls back to the existing client error and retry flow when initial data cannot load', async () => {
  calls.library.mockRejectedValue(new Error('Database unavailable'));
  expect(await getInitialLibraryData()).toBeUndefined();
  calls.collections.mockRejectedValue(new Error('Database unavailable'));
  expect(await getInitialCollections()).toBeUndefined();
});

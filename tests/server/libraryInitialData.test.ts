import { beforeEach, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  auth: vi.fn(),
  library: vi.fn(),
  collections: vi.fn(),
  summary: vi.fn(),
  textStarts: vi.fn(),
  cookies: {} as Record<string, string>,
}));
vi.mock('next/headers', async (original) => ({
  ...(await original<typeof import('next/headers')>()),
  cookies: async () => ({
    get: (name: string) => (name in calls.cookies ? { value: calls.cookies[name] } : undefined),
  }),
}));
vi.mock('@/lib/server/auth', () => ({ getAuthFromRequest: calls.auth }));
vi.mock('@/lib/server/library', () => ({
  listLibrary: calls.library,
  listCollections: calls.collections,
  collectionSummary: calls.summary,
  libraryId: (value: string) => BigInt(value),
}));
vi.mock('@/lib/server/medias/textStarts', () => ({ withTextStarts: calls.textStarts }));
import { getInitialCollections, getInitialLibraryData } from '@/lib/server/libraryInitialData';

beforeEach(() => {
  vi.resetAllMocks();
  calls.cookies = {};
  calls.auth.mockResolvedValue({ user: { id: 7n }, session: { id: 1n } });
  calls.library.mockResolvedValue({ files: [], total: 0, page: 1, hasMore: false });
  calls.textStarts.mockImplementation(async (_userId, files) => files);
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

it('opens with the first lines of its text files', async () => {
  const note = { id: '1', mime: 'text/plain' };
  calls.library.mockResolvedValue({ files: [note], total: 1, page: 1, hasMore: false });
  calls.textStarts.mockResolvedValue([{ ...note, textStart: 'Packing list' }]);
  expect(await getInitialLibraryData()).toEqual({
    page: { files: [{ ...note, textStart: 'Packing list' }], total: 1, page: 1, hasMore: false },
  });
  expect(calls.textStarts).toHaveBeenCalledWith(7n, [note]);
});

it('loads the library and the favorites in the order each remembered, never a collection', async () => {
  calls.cookies = { pixb_library_order: 'added', pixb_favorites_order: 'oldest' };
  expect(await getInitialLibraryData()).toMatchObject({ order: 'added' });
  expect(calls.library).toHaveBeenLastCalledWith(7n, new URLSearchParams({ order: 'added' }));
  expect(await getInitialLibraryData({ favorites: true })).toMatchObject({ order: 'oldest' });
  expect(calls.library).toHaveBeenLastCalledWith(
    7n,
    new URLSearchParams({ order: 'oldest', favorite: 'true' }),
  );
  expect(await getInitialLibraryData({ collectionId: '42' })).not.toHaveProperty('order');
  expect(calls.library).toHaveBeenLastCalledWith(7n, new URLSearchParams({ collection: '42' }));
  // Favorites don't offer the order by upload, and a cookie can hold anything.
  calls.cookies = { pixb_library_order: 'custom', pixb_favorites_order: 'added' };
  expect(await getInitialLibraryData()).not.toHaveProperty('order');
  expect(await getInitialLibraryData({ favorites: true })).not.toHaveProperty('order');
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

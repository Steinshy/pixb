import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  media: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    groupBy: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  collection: {
    count: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  collectionMedia: {
    createMany: vi.fn(),
    deleteMany: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  getAuthFromRequest: vi.fn(),
  getApiKeyFromRequest: vi.fn(),
  apiKeyHasScope: vi.fn(),
}));
const rotate = vi.hoisted(() => vi.fn());
const documents = vi.hoisted(() => ({ documentsContaining: vi.fn(), documentMatches: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
vi.mock('@/lib/server/auth', () => auth);
vi.mock('@/lib/server/documentSearch', () => documents);
vi.mock('@/lib/server/medias/uid', () => ({ generateUniqueMediaUid: rotate }));
vi.mock('@/lib/server/instance', () => ({
  getInstanceSettings: async () => ({ publicUrl: 'https://pixb.test' }),
}));
import {
  libraryAuth,
  libraryId,
  libraryName,
  libraryFile,
  fileKind,
  listLibrary,
  listLibraryMonths,
  listCollections,
  ownedFile,
  collectionMembership,
  setFileSharing,
  updateLibraryFile,
  deleteLibraryFile,
} from '@/lib/server/library';
import { POST as createCollection } from '@/app/api/v1/collections/route';
import { PATCH as renameCollection } from '@/app/api/v1/collections/[id]/route';
function file(extra: Record<string, unknown> = {}) {
  return {
    id: 1n,
    user_id: 10n,
    uid: 'old-public-uid',
    filename: 'photo.jpg',
    mime_type: 'image/jpeg',
    size: 125n,
    file_data: '/private/storage/file.jpg',
    content_hash: null,
    live_id: null,
    live_photo_id: null,
    share_password_digest: null,
    share_expires_at: null,
    source_keys: [],
    created_at: new Date('2026-01-01'),
    updated_at: new Date('2026-01-01'),
    is_shared: false,
    is_favorite: false,
    upload_id: null,
    captured_at: null,
    timeline_at: new Date('2026-01-01'),
    timeline_month: new Date('2026-01-01'),
    width: null,
    height: null,
    deleted_at: null,
    collections: [{ collection_id: 3n }],
    ...extra,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn) =>
    typeof fn === 'function' ? fn(db) : Promise.all(fn),
  );
  documents.documentsContaining.mockResolvedValue([]);
  documents.documentMatches.mockResolvedValue(new Map());
  db.media.findFirst.mockResolvedValue(file());
  // How many files are deleted is asked with every collection page.
  db.media.count.mockImplementation(async ({ where }) => (where.deleted_at ? 2 : 1));
  db.media.findMany.mockResolvedValue([file()]);
  db.media.groupBy.mockResolvedValue([]);
  db.media.update.mockImplementation(async ({ data }) => file(data));
  db.media.updateMany.mockResolvedValue({ count: 1 });
  db.collection.findFirst.mockResolvedValue({ id: 3n, user_id: 10n, name: 'Trips' });
  db.collection.count.mockResolvedValue(0);
  auth.getAuthFromRequest.mockResolvedValue({ user: { id: 10n }, session: { id: 2n } });
  auth.getApiKeyFromRequest.mockResolvedValue(null);
  auth.apiKeyHasScope.mockReturnValue(true);
  rotate.mockResolvedValue('new-public-uid');
});

describe('collection name limits through the API', () => {
  it.each(['create', 'rename'] as const)('rejects malformed JSON on %s', async (operation) => {
    const response = await (operation === 'create' ? createCollection : renameCollection)(
      new Request('http://local', { method: 'POST', body: '{' }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'invalidInput' });
    expect(db.collection.create).not.toHaveBeenCalled();
    expect(db.collection.update).not.toHaveBeenCalled();
  });
  it('lists only collections belonging to the authenticated owner', async () => {
    db.collection.findMany.mockResolvedValue([]);
    const { GET } = await import('@/app/api/v1/collections/route');
    const response = await GET(new Request('http://local'), { params: Promise.resolve({}) });
    expect(await response.json()).toEqual({
      collections: [],
      total: 0,
      page: 1,
      hasMore: false,
      deletedFiles: 2,
    });
    expect(db.collection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user_id: 10n }, skip: 0, take: 40 }),
    );
  });
  it('pages, searches and orders collections on the server like files', async () => {
    db.collection.findMany.mockResolvedValue([]);
    db.collection.count.mockResolvedValue(81);
    const { GET } = await import('@/app/api/v1/collections/route');
    const response = await GET(
      new Request('http://local/api/v1/collections?q=%20Trip%20&order=oldest&page=2'),
      { params: Promise.resolve({}) },
    );
    expect(await response.json()).toEqual({
      collections: [],
      total: 81,
      page: 2,
      hasMore: true,
      deletedFiles: 2,
    });
    const where = { user_id: 10n, name: { contains: 'Trip', mode: 'insensitive' } };
    expect(db.collection.count).toHaveBeenCalledWith({ where });
    expect(db.collection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where,
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        skip: 40,
        take: 40,
      }),
    );
    for (const page of ['0', '-3', 'abc']) {
      await GET(new Request(`http://local/api/v1/collections?page=${page}`), {
        params: Promise.resolve({}),
      });
      expect(db.collection.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ skip: 0, take: 40 }),
      );
    }
  });
  it('reads one owned collection and hides any other owner collection', async () => {
    const { GET } = await import('@/app/api/v1/collections/[id]/route');
    db.collection.findFirst.mockResolvedValueOnce({
      id: 3n,
      name: 'Trips',
      description: null,
      share: null,
      _count: { medias: 0 },
      medias: [],
    });
    const found = await GET(new Request('http://local'), { params: Promise.resolve({ id: '3' }) });
    expect((await found.json()).collection).toMatchObject({ id: '3', name: 'Trips', count: 0 });
    expect(db.collection.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: 3n, user_id: 10n } }),
    );
    db.collection.findFirst.mockResolvedValueOnce(null);
    const missing = await GET(new Request('http://local'), {
      params: Promise.resolve({ id: '4' }),
    });
    expect(missing.status).toBe(404);
  });
  it.each([0, 1])('deletes only owned collections (matching records: %s)', async (count) => {
    db.collection.deleteMany.mockResolvedValueOnce({ count });
    const { DELETE } = await import('@/app/api/v1/collections/[id]/route');
    const response = await DELETE(new Request('http://local'), {
      params: Promise.resolve({ id: '3' }),
    });
    expect(response.status).toBe(count ? 200 : 404);
    expect(db.collection.deleteMany).toHaveBeenCalledWith({ where: { id: 3n, user_id: 10n } });
    expect(db.$executeRaw).toHaveBeenCalled();
  });
  it.each(['POST', 'DELETE'] as const)(
    'changes collection membership through %s with write scope',
    async (method) => {
      const route = await import('@/app/api/v1/collections/[id]/members/route');
      db.collectionMedia.createMany.mockResolvedValue({ count: 1 });
      db.collectionMedia.deleteMany.mockResolvedValue({ count: 1 });
      db.media.count.mockResolvedValueOnce(1);
      const response = await route[method](
        new Request('http://local', { method, body: JSON.stringify({ ids: ['1'] }) }),
        { params: Promise.resolve({ id: '3' }) },
      );
      expect(response.status).toBe(200);
      expect(
        method === 'POST' ? db.collectionMedia.createMany : db.collectionMedia.deleteMany,
      ).toHaveBeenCalled();
    },
  );
  it('rejects malformed membership requests without modifying records', async () => {
    const { POST } = await import('@/app/api/v1/collections/[id]/members/route');
    const response = await POST(new Request('http://local', { method: 'POST', body: '{' }), {
      params: Promise.resolve({ id: '3' }),
    });
    expect(response.status).toBe(422);
    expect(db.collectionMedia.createMany).not.toHaveBeenCalled();
  });
  it.each(['create', 'rename'] as const)('accepts 100 characters on %s', async (operation) => {
    const name = 'a'.repeat(100);
    db.collection.findFirst.mockResolvedValue({
      id: 3n,
      user_id: 10n,
      name,
      description: null,
      share: null,
      _count: { medias: 0 },
      medias: [],
    });
    db.collection.create.mockResolvedValue({ id: 3n, name, description: null });
    db.collection.update.mockResolvedValue({ id: 3n, name, description: 'A quiet note' });
    const response = await (operation === 'create' ? createCollection : renameCollection)(
      new Request('http://local/api/v1/collections/3', {
        method: operation === 'create' ? 'POST' : 'PATCH',
        body: JSON.stringify({
          name,
          ...(operation === 'rename' ? { description: 'A quiet note' } : {}),
        }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(response.status).toBe(operation === 'create' ? 201 : 200);
    expect((await response.json()).collection.name).toBe(name);
  });

  it.each(['create', 'rename'] as const)(
    'rejects 101 characters on %s without saving',
    async (operation) => {
      const response = await (operation === 'create' ? createCollection : renameCollection)(
        new Request('http://local/api/v1/collections/3', {
          method: operation === 'create' ? 'POST' : 'PATCH',
          body: JSON.stringify({ name: 'a'.repeat(101) }),
        }),
        { params: Promise.resolve({ id: '3' }) },
      );
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        message: 'Invalid name',
        code: 'invalidName',
        items: { name: ['is invalid'] },
      });
      expect(db.collection.create).not.toHaveBeenCalled();
      expect(db.collection.update).not.toHaveBeenCalled();
    },
  );
  it('validates and trims an edited collection description', async () => {
    db.collection.findFirst.mockResolvedValue(summaryRow({ description: 'A quiet note' }));
    db.collection.update.mockResolvedValue({ id: 3n, name: 'Trips', description: 'A quiet note' });
    const valid = await renameCollection(
      new Request('http://local/api/v1/collections/3', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Trips', description: '  A quiet note  ' }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(valid.status).toBe(200);
    expect(db.collection.update).toHaveBeenLastCalledWith({
      where: { id: 3n },
      data: { name: 'Trips', description: 'A quiet note' },
    });
    const invalid = await renameCollection(
      new Request('http://local/api/v1/collections/3', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Trips', description: 'x'.repeat(501) }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(invalid.status).toBe(422);
  });
  it.each([null, '   '])('removes a collection description set to %j', async (description) => {
    db.collection.findFirst.mockResolvedValue(summaryRow());
    db.collection.update.mockResolvedValue({ id: 3n, name: 'Trips', description: null });
    const response = await renameCollection(
      new Request('http://local/api/v1/collections/3', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Trips', description }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(response.status).toBe(200);
    expect(db.collection.update).toHaveBeenLastCalledWith({
      where: { id: 3n },
      data: { name: 'Trips', description: null },
    });
  });
});
function summaryRow(extra: Record<string, unknown> = {}) {
  return {
    id: 3n,
    user_id: 10n,
    name: 'Trips',
    description: null,
    cover_media_id: null,
    share: null,
    _count: { medias: 3 },
    medias: [],
    ...extra,
  };
}
describe('collection cover', () => {
  const patch = (body: unknown) =>
    renameCollection(
      new Request('http://local/api/v1/collections/3', {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
  beforeEach(() => {
    db.collection.findFirst.mockResolvedValue(summaryRow());
    db.media.findMany.mockResolvedValue([{ id: 7n, uid: 'cover', mime_type: 'image/png' }]);
  });

  it.each([
    ['image/png', 'image'],
    ['video/mp4', 'video'],
  ])('sets a %s member as the cover on its own, under the collection lock', async (mime) => {
    db.collectionMedia.findFirst.mockResolvedValue({ media: { mime_type: mime } });
    db.collection.findFirst
      .mockResolvedValueOnce(summaryRow())
      .mockResolvedValue(summaryRow({ cover_media_id: 7n }));
    const response = await patch({ coverMediaId: '7' });
    expect(response.status).toBe(200);
    expect((await response.json()).collection.coverMediaId).toBe('7');
    expect(db.collectionMedia.findFirst).toHaveBeenCalledWith({
      where: { collection_id: 3n, media_id: 7n, user_id: 10n, media: { deleted_at: null } },
      select: { media: { select: { mime_type: true } } },
    });
    expect(db.$executeRaw).toHaveBeenCalled();
    expect(db.collection.update).toHaveBeenCalledWith({
      where: { id: 3n },
      data: { cover_media_id: 7n },
    });
  });

  it('returns to the automatic cover with null without checking membership', async () => {
    const response = await patch({ coverMediaId: null });
    expect(response.status).toBe(200);
    expect((await response.json()).collection.coverMediaId).toBeNull();
    expect(db.collectionMedia.findFirst).not.toHaveBeenCalled();
    expect(db.collection.update).toHaveBeenCalledWith({
      where: { id: 3n },
      data: { cover_media_id: null },
    });
  });

  it.each([
    ['a file outside the collection', '7', null],
    ['a document', '7', { media: { mime_type: 'application/pdf' } }],
    ['an audio file', '7', { media: { mime_type: 'audio/mpeg' } }],
    ['a numeric id', 7, null],
    ['a malformed id', 'abc', null],
    ['a zero id', '0', null],
  ])('refuses %s as the cover without saving', async (_label, coverMediaId, member) => {
    db.collectionMedia.findFirst.mockResolvedValue(member);
    const response = await patch({ coverMediaId });
    expect(response.status).toBe(422);
    expect(db.collection.update).not.toHaveBeenCalled();
  });

  it('refuses an edit that changes nothing', async () => {
    const response = await patch({});
    expect(response.status).toBe(422);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.collection.update).not.toHaveBeenCalled();
  });

  it('leads the collage with the chosen cover and keeps the next files after it', async () => {
    const member = (id: bigint) => ({ media: { id, uid: `m${id}`, mime_type: 'image/jpeg' } });
    db.collection.findMany.mockResolvedValue([
      summaryRow({ cover_media_id: 2n, medias: [member(1n), member(2n), member(3n)] }),
      summaryRow({ id: 4n, cover_media_id: 9n, medias: [member(1n)] }),
    ]);
    db.collection.count.mockResolvedValue(2);
    db.media.findMany.mockResolvedValue([{ id: 9n, uid: 'clip', mime_type: 'video/mp4' }]);
    const [chosen, older] = (await listCollections(10n)).collections;
    expect(db.media.findMany).toHaveBeenCalledTimes(1);
    expect(db.media.findMany).toHaveBeenCalledWith({
      where: { id: { in: [2n, 9n] }, user_id: 10n, deleted_at: null },
      select: { id: true, uid: true, mime_type: true },
      take: 2,
    });
    // The cover of the first collection was not returned, so its collage stays automatic.
    expect(chosen.previews.map((preview) => preview.id)).toEqual(['1', '2', '3']);
    expect(older.previews.map((preview) => preview.id)).toEqual(['9', '1']);
    expect(older.cover).toBe('/thumb/clip');
  });
});
describe('library access and serialization', () => {
  it('reports an invalid collection as a missing collection, not a missing file', async () => {
    await expect(listLibrary(10n, new URLSearchParams('collection=invalid'))).rejects.toMatchObject(
      { code: 'collectionNotFound', status: 404 },
    );
    expect(db.media.findMany).not.toHaveBeenCalled();
    expect(() => libraryId('invalid')).toThrow(expect.objectContaining({ code: 'notFound' }));
  });
  it('requires a live session or scoped key', async () => {
    auth.getAuthFromRequest.mockResolvedValue(null);
    await expect(libraryAuth(new Request('http://local'))).rejects.toMatchObject({ status: 401 });
  });
  it('does not let a cookie bypass an explicit read-only Bearer key', async () => {
    auth.getApiKeyFromRequest.mockResolvedValue({ user: { id: 20n }, apiKey: { id: 1n } });
    auth.apiKeyHasScope.mockReturnValue(false);
    await expect(
      libraryAuth(
        new Request('http://local', { headers: { authorization: 'Bearer key' } }),
        'write',
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(auth.getAuthFromRequest).not.toHaveBeenCalled();
  });
  it('rejects an invalid explicit key even with a valid session', async () => {
    await expect(
      libraryAuth(new Request('http://local', { headers: { authorization: 'Bearer invalid' } })),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('accepts a scoped key without a session', async () => {
    auth.getApiKeyFromRequest.mockResolvedValue({ user: { id: 20n }, apiKey: { id: 1n } });
    expect(
      await libraryAuth(
        new Request('http://local', { headers: { authorization: 'Bearer key' } }),
        'write',
      ),
    ).toEqual({ id: 20n });
    expect(auth.apiKeyHasScope).toHaveBeenCalledWith(expect.anything(), 'write');
  });
  it('serializes identifiers and file sizes without storage paths or credentials', () => {
    const result = libraryFile(file());
    expect(result).toMatchObject({
      id: '1',
      size: '125',
      collections: ['3'],
      favorite: false,
      shared: false,
      links: { original: '/raw/old-public-uid.jpg', share: '/s/old-public-uid.jpg' },
    });
    expect(JSON.stringify(result)).not.toMatch(/file_data|private\/storage|access_token|user_id/);
  });
  it.each([
    ['image/png', 'image'],
    ['image/gif', 'image'],
    ['image/svg+xml', 'other'],
    ['text/html', 'document'],
    ['video/mp4', 'video'],
    ['audio/mpeg', 'audio'],
    ['application/pdf', 'document'],
    ['application/zip', 'other'],
  ])('classifies %s as %s', (mime, kind) => {
    expect(fileKind(mime)).toBe(kind);
  });
  it.each(['0', '-1', 'abc', '1.5', '999999999999999999999x'])('rejects invalid id %s', (id) =>
    expect(() => libraryId(id)).toThrow(),
  );
  it.each(['', '  ', '../file', 'file/name', 'file\\name', 'name\nline', 'a'.repeat(256)])(
    'rejects unsafe or empty names',
    (name) => expect(() => libraryName(name)).toThrow(),
  );
  it('accepts unicode display names without changing storage', async () => {
    await updateLibraryFile(10n, 1n, { name: 'Été.jpg', favorite: true });
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { filename: 'Été.jpg', is_favorite: true } }),
    );
  });
  it('falls back to a scoped key when there is no session', async () => {
    auth.getAuthFromRequest.mockResolvedValue(null);
    auth.getApiKeyFromRequest.mockResolvedValue({ user: { id: 20n }, apiKey: { id: 1n } });
    expect(await libraryAuth(new Request('http://local?api_key=key'))).toEqual({ id: 20n });
    auth.apiKeyHasScope.mockReturnValue(false);
    await expect(libraryAuth(new Request('http://local'), 'delete')).rejects.toMatchObject({
      status: 403,
    });
  });
  it.each([
    ['image', { mime_type: { startsWith: 'image/' }, NOT: { mime_type: 'image/svg+xml' } }],
    ['document', { OR: expect.arrayContaining([{ mime_type: 'application/pdf' }]) }],
    [
      'other',
      {
        NOT: {
          OR: expect.arrayContaining([
            { mime_type: { startsWith: 'video/' } },
            { mime_type: { startsWith: 'audio/' } },
          ]),
        },
      },
    ],
  ])('filters the %s file type on the server', async (type, filter) => {
    await listLibrary(10n, new URLSearchParams({ type }));
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 10n, deleted_at: null, live_photo_id: null, ...filter },
      }),
    );
  });
  it('saves a favorite change together with a rename', async () => {
    const result = await updateLibraryFile(10n, 1n, { name: 'Summer.jpg', favorite: true });
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1n },
        data: { filename: 'Summer.jpg', is_favorite: true },
      }),
    );
    expect(result).toMatchObject({ name: 'Summer.jpg', favorite: true });
  });
  it('renames without touching the favorite flag', async () => {
    await updateLibraryFile(10n, 1n, { name: 'Winter.jpg' });
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { filename: 'Winter.jpg' } }),
    );
  });
  it('rejects non-boolean favorite updates', async () => {
    await expect(updateLibraryFile(10n, 1n, { favorite: 'true' })).rejects.toMatchObject({
      status: 422,
      items: { favorite: ['must be true or false'] },
    });
    expect(db.media.update).not.toHaveBeenCalled();
  });
  it('scopes single-file reads to the owner', async () => {
    db.media.findFirst.mockResolvedValue(null);
    await expect(ownedFile(20n, 1n)).rejects.toMatchObject({ status: 404 });
    expect(db.media.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1n, user_id: 20n, deleted_at: null, live_photo_id: null },
      }),
    );
  });
});
describe('server-side library queries', () => {
  it('lists files across the whole private library with a stable server page', async () => {
    await listLibrary(10n, new URLSearchParams('page=2'));
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 10n, deleted_at: null, live_photo_id: null },
        skip: 40,
        take: 40,
        orderBy: [{ timeline_at: 'desc' }, { id: 'desc' }],
      }),
    );
  });
  it('finds documents by their text too, and explains only what the name does not', async () => {
    documents.documentsContaining.mockResolvedValue([2n]);
    const textMatch = { before: 'the ', match: 'Summer', after: ' plan' };
    documents.documentMatches.mockResolvedValue(new Map([[2n, textMatch]]));
    db.media.findMany.mockResolvedValue([
      file({ id: 1n, filename: 'SUMMER.jpg' }),
      file({ id: 2n, filename: 'notes.pdf' }),
    ]);
    const { files } = await listLibrary(10n, new URLSearchParams('q= summer &favorite=true'));
    expect(documents.documentsContaining).toHaveBeenCalledWith(10n, 'summer');
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          user_id: 10n,
          deleted_at: null,
          live_photo_id: null,
          is_favorite: true,
          AND: {
            OR: [{ filename: { contains: 'summer', mode: 'insensitive' } }, { id: { in: [2n] } }],
          },
        }),
      }),
    );
    expect(documents.documentMatches).toHaveBeenCalledWith(10n, [2n], 'summer');
    expect(files.map((found) => found.textMatch)).toEqual([undefined, textMatch]);
  });
  it('combines sharing, search, favorites, collection, and file type within the owner scope', async () => {
    await listLibrary(
      10n,
      new URLSearchParams(
        'q=summer&favorite=true&shared=true&collection=3&type=audio&order=oldest',
      ),
    );
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          user_id: 10n,
          deleted_at: null,
          live_photo_id: null,
          AND: { filename: { contains: 'summer', mode: 'insensitive' } },
          is_favorite: true,
          is_shared: true,
          collections: { some: { collection_id: 3n } },
          mime_type: { startsWith: 'audio/' },
        },
        orderBy: [{ timeline_at: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(db.media.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ user_id: 10n, is_shared: true }),
    });
  });
  it.each(['false', 'invalid'])(
    'does not enable shared-only results for shared=%s',
    async (shared) => {
      await listLibrary(10n, new URLSearchParams({ shared }));
      expect(db.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { user_id: 10n, deleted_at: null, live_photo_id: null } }),
      );
    },
  );
  it.each(['', '&order=custom'])(
    'lists a collection in its own order by default%s, and says whether it is arranged',
    async (order) => {
      db.collectionMedia.findMany.mockResolvedValue([{ media: file({ id: 9n }) }]);
      db.collectionMedia.findFirst.mockResolvedValue({ position: 1 });
      const page = await listLibrary(
        10n,
        new URLSearchParams(`collection=3&type=audio&page=2&from=2026-01${order}`),
      );
      expect(page).toMatchObject({ files: [{ id: '9' }], arranged: true });
      expect(page).not.toHaveProperty('months');
      expect(db.collectionMedia.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            collection_id: 3n,
            // A month means nothing in this order, so it is left out.
            media: expect.objectContaining({
              user_id: 10n,
              deleted_at: null,
              live_photo_id: null,
              mime_type: { startsWith: 'audio/' },
            }),
          },
          orderBy: [
            { position: { sort: 'asc', nulls: 'last' } },
            { media: { timeline_at: 'desc' } },
            { media_id: 'desc' },
          ],
          skip: 40,
          take: 40,
        }),
      );
      expect(db.media.findMany).not.toHaveBeenCalled();
    },
  );
  it('counts months for a collection nobody arranged, unless its own order is asked for', async () => {
    db.collectionMedia.findMany.mockResolvedValue([{ media: file() }]);
    db.collectionMedia.findFirst.mockResolvedValue(null);
    expect(await listLibrary(10n, new URLSearchParams('collection=3'))).toMatchObject({
      arranged: false,
      months: [],
    });
    expect(
      await listLibrary(10n, new URLSearchParams('collection=3&order=custom')),
    ).not.toHaveProperty('months');
  });
  it('lists the latest uploads first, where a month means nothing', async () => {
    const page = await listLibrary(10n, new URLSearchParams('order=added&from=2026-01&page=2'));
    expect(page).not.toHaveProperty('months');
    expect(db.media.groupBy).not.toHaveBeenCalled();
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 10n, deleted_at: null, live_photo_id: null },
        orderBy: { id: 'desc' },
        skip: 40,
      }),
    );
  });
  it('counts the whole months of a page with the filters of the list', async () => {
    db.media.groupBy.mockResolvedValue([
      { timeline_month: new Date('2026-01-01'), _count: { _all: 312 } },
    ]);
    const page = await listLibrary(10n, new URLSearchParams('favorite=true&from=2026-01'));
    expect(page.months).toEqual([{ month: '2026-01', count: 312 }]);
    expect(db.media.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { user_id: 10n, deleted_at: null, live_photo_id: null, is_favorite: true },
            { timeline_month: { in: [new Date('2026-01-01')] } },
          ],
        },
      }),
    );
  });
  it('ignores a collection order outside a collection', async () => {
    const page = await listLibrary(10n, new URLSearchParams('order=custom'));
    expect(page).not.toHaveProperty('arranged');
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ timeline_at: 'desc' }, { id: 'desc' }] }),
    );
  });
  it('counts files per month with the filters of the list', async () => {
    db.media.groupBy.mockResolvedValue([
      { timeline_month: new Date('2026-12-01'), _count: { _all: 12 } },
      { timeline_month: new Date('1999-02-01'), _count: { _all: 1 } },
    ]);
    expect(await listLibraryMonths(10n, new URLSearchParams('favorite=true&from=2026-01'))).toEqual(
      [
        { month: '2026-12', count: 12 },
        { month: '1999-02', count: 1 },
      ],
    );
    expect(db.media.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['timeline_month'],
        where: { user_id: 10n, deleted_at: null, live_photo_id: null, is_favorite: true },
      }),
    );
  });
  it.each([
    ['newest', { lt: new Date('2027-01-01') }],
    ['oldest', { gte: new Date('2026-12-01') }],
  ])('starts at a month and goes on from there, %s first', async (order, timeline_at) => {
    db.media.count.mockImplementation(async ({ where }) => (where.AND ? 41 : 500));
    const params = new URLSearchParams({ from: '2026-12', order });
    // The total stays the whole library; only the pages left depend on the month.
    expect(await listLibrary(10n, params)).toMatchObject({ total: 500, hasMore: true });
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ user_id: 10n, deleted_at: null, live_photo_id: null }, { timeline_at }] },
      }),
    );
    params.set('page', '2');
    expect(await listLibrary(10n, params)).toMatchObject({ hasMore: false });
  });
  it.each(['2026-13', '2026', 'x', '2026-1', '12026-01'])(
    'ignores a month that is not one: %s',
    async (from) => {
      await listLibrary(10n, new URLSearchParams({ from }));
      expect(db.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { user_id: 10n, deleted_at: null, live_photo_id: null } }),
      );
    },
  );
  it('lists deleted files only when they are asked for', async () => {
    await listLibrary(10n, new URLSearchParams('deleted=true'));
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 10n, deleted_at: { not: null }, live_photo_id: null },
      }),
    );
  });
  it('rejects another user’s collection filter', async () => {
    db.collection.findFirst.mockResolvedValue(null);
    await expect(listLibrary(20n, new URLSearchParams('collection=3'))).rejects.toMatchObject({
      status: 404,
    });
    expect(db.media.findMany).not.toHaveBeenCalled();
  });
  it.each(['-1', 'NaN', '1.5', 'Infinity'])('normalizes malformed page %s', async (page) => {
    const r = await listLibrary(10n, new URLSearchParams({ page }));
    expect(r.page).toBe(1);
  });
  it('returns hasMore from database count', async () => {
    db.media.count.mockResolvedValue(81);
    const r = await listLibrary(10n, new URLSearchParams('page=2'));
    expect(r).toMatchObject({ page: 2, total: 81, hasMore: true });
  });
  it('gives PDF documents a preview and a first page, and text a preview only', () => {
    expect(libraryFile(file({ mime_type: 'application/pdf' })).links).toMatchObject({
      preview: '/preview/old-public-uid',
      thumbnail: '/thumb/old-public-uid',
    });
    expect(libraryFile(file({ mime_type: 'text/html' })).links).toMatchObject({
      preview: '/preview/old-public-uid',
      thumbnail: null,
    });
    expect(libraryFile(file({ mime_type: 'application/zip' })).links).toMatchObject({
      preview: null,
      thumbnail: null,
    });
  });
  it('scopes collection listings and covers to the owner', async () => {
    db.collection.findMany.mockResolvedValue([
      {
        id: 3n,
        name: 'Trips',
        description: 'A note',
        share: {
          uid: 'abcdefghijklmnopqrstuv',
          allow_download: false,
          password_digest: 'digest',
          expires_at: new Date('2027-01-01T00:00:00.000Z'),
        },
        cover_media_id: 1n,
        _count: { medias: 2 },
        medias: [{ media: { id: 1n, uid: 'cover', mime_type: 'image/jpeg' } }],
      },
    ]);
    db.collection.count.mockResolvedValue(1);
    db.media.findMany.mockResolvedValue([{ id: 1n, uid: 'cover', mime_type: 'image/jpeg' }]);
    expect((await listCollections(10n)).collections).toEqual([
      {
        id: '3',
        name: 'Trips',
        description: 'A note',
        count: 2,
        cover: '/thumb/cover',
        previews: [{ id: '1', kind: 'image', thumbnail: '/thumb/cover' }],
        shared: true,
        shareUrl: '/c/abcdefghijklmnopqrstuv',
        allowDownload: false,
        passwordProtected: true,
        expiresAt: '2027-01-01T00:00:00.000Z',
        coverMediaId: '1',
      },
    ]);
    expect(db.collection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 10n },
        include: expect.objectContaining({
          _count: { select: { medias: { where: { media: { deleted_at: null } } } } },
          medias: expect.objectContaining({
            where: { media: { user_id: 10n, deleted_at: null } },
            take: 3,
            orderBy: { media_id: 'asc' },
          }),
        }),
      }),
    );
  });
  it('includes mixed-media previews without exposing storage paths or using document URLs as images', async () => {
    db.collection.findMany.mockResolvedValue([
      {
        id: 3n,
        name: 'Mixed',
        description: null,
        _count: { medias: 4 },
        medias: [
          { media: { id: 1n, uid: 'video+id', mime_type: 'video/mp4' } },
          { media: { id: 2n, uid: 'audio', mime_type: 'audio/wav' } },
          { media: { id: 3n, uid: 'pdf', mime_type: 'application/pdf' } },
        ],
      },
      { id: 4n, name: 'Empty', description: null, _count: { medias: 0 }, medias: [] },
    ]);
    const { collections } = await listCollections(10n);
    expect(collections[0]).toEqual({
      id: '3',
      name: 'Mixed',
      description: null,
      count: 4,
      cover: '/thumb/video%2Bid',
      previews: [
        { id: '1', kind: 'video', thumbnail: '/thumb/video%2Bid' },
        { id: '2', kind: 'audio', thumbnail: null },
        { id: '3', kind: 'document', thumbnail: null },
      ],
      shared: false,
      shareUrl: null,
      allowDownload: true,
      passwordProtected: false,
      expiresAt: null,
      coverMediaId: null,
    });
    expect(collections[1]).toEqual({
      id: '4',
      name: 'Empty',
      description: null,
      count: 0,
      cover: null,
      previews: [],
      shared: false,
      shareUrl: null,
      allowDownload: true,
      passwordProtected: false,
      expiresAt: null,
      coverMediaId: null,
    });
  });
});
describe('collection membership and sharing lifecycle', () => {
  it('adds unique memberships without moving or copying files', async () => {
    await collectionMembership(10n, 3n, ['1', '1'], true);
    expect(db.collectionMedia.createMany).toHaveBeenCalledWith({
      data: [{ collection_id: 3n, media_id: 1n, user_id: 10n }],
      skipDuplicates: true,
    });
    expect(db.media.update).not.toHaveBeenCalled();
  });
  it('removes memberships without deleting the underlying files', async () => {
    await collectionMembership(10n, 3n, ['1'], false);
    expect(db.collectionMedia.deleteMany).toHaveBeenCalledWith({
      where: { collection_id: 3n, media_id: { in: [1n] } },
    });
    expect(db.media.updateMany).not.toHaveBeenCalled();
  });
  it.each([[[]], [['1', 2]]])(
    'names the ids field when membership input is invalid',
    async (ids) => {
      await expect(collectionMembership(10n, 3n, ids, true)).rejects.toMatchObject({
        status: 422,
        items: { ids: ['must list 1 to 200 file IDs'] },
      });
      expect(db.collectionMedia.createMany).not.toHaveBeenCalled();
    },
  );
  it('rejects cross-user collections', async () => {
    db.collection.findFirst.mockResolvedValue(null);
    await expect(collectionMembership(20n, 3n, ['1'], true)).rejects.toMatchObject({ status: 404 });
    expect(db.collectionMedia.createMany).not.toHaveBeenCalled();
  });
  it('rejects mixed owned and foreign files atomically', async () => {
    await expect(collectionMembership(10n, 3n, ['1', '2'], true)).rejects.toMatchObject({
      status: 404,
    });
    expect(db.collectionMedia.createMany).not.toHaveBeenCalled();
  });
  it.each([[], ['1', 1], null, Array(201).fill('1')])(
    'rejects malformed membership batches',
    async (ids) => {
      await expect(collectionMembership(10n, 3n, ids, true)).rejects.toMatchObject({ status: 422 });
    },
  );
  it('enables sharing explicitly', async () => {
    const result = await setFileSharing(10n, 1n, true);
    expect(result.shared).toBe(true);
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { is_shared: true } }),
    );
  });
  it('returns an existing shared URL without rotating it', async () => {
    db.media.findFirst.mockResolvedValue(file({ is_shared: true }));
    const result = await setFileSharing(10n, 1n, true);
    expect(result.links.share).toBe('/s/old-public-uid.jpg');
    expect(db.media.update).not.toHaveBeenCalled();
    expect(rotate).not.toHaveBeenCalled();
  });
  it('revokes sharing and rotates every public asset URL atomically', async () => {
    db.media.findFirst.mockResolvedValue(file({ is_shared: true }));
    const result = await setFileSharing(10n, 1n, false);
    expect(result.shared).toBe(false);
    expect(result.links.original).toBe('/raw/new-public-uid.jpg');
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          is_shared: false,
          uid: 'new-public-uid',
          share_password_digest: null,
          share_expires_at: null,
        },
      }),
    );
    expect(db.$executeRaw).toHaveBeenCalled();
  });
  it('does not let a different owner enable sharing', async () => {
    db.media.findFirst.mockResolvedValue(null);
    await expect(setFileSharing(20n, 1n, true)).rejects.toMatchObject({ status: 404 });
    expect(db.media.update).not.toHaveBeenCalled();
  });
  it('makes repeated stop-sharing requests idempotent', async () => {
    const result = await setFileSharing(10n, 1n, false);
    expect(result.shared).toBe(false);
    expect(rotate).not.toHaveBeenCalled();
  });
  it('hides a deleted file without removing anything', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23') });
    await deleteLibraryFile(10n, 1n);
    vi.useRealTimers();
    expect(db.media.updateMany).toHaveBeenCalledWith({
      where: { id: 1n, user_id: 10n, deleted_at: null, live_photo_id: null },
      data: { deleted_at: new Date('2026-12-23') },
    });
    expect(db.media.deleteMany).not.toHaveBeenCalled();
  });
});

describe('media HTTP handlers', () => {
  const context = { params: Promise.resolve({ id: '1' }) };
  it('requires authentication for metadata', async () => {
    auth.getAuthFromRequest.mockResolvedValue(null);
    const { GET } = await import('@/app/api/v1/medias/[id]/route');
    expect((await GET(new Request('http://local'), context)).status).toBe(401);
  });
  it('requires delete scope for API-key deletion', async () => {
    auth.getApiKeyFromRequest.mockResolvedValue({ user: { id: 10n }, apiKey: { id: 1n } });
    auth.apiKeyHasScope.mockReturnValue(false);
    const { DELETE } = await import('@/app/api/v1/medias/[id]/route');
    expect(
      (
        await DELETE(
          new Request('http://local', { headers: { authorization: 'Bearer key' } }),
          context,
        )
      ).status,
    ).toBe(403);
    expect(db.media.updateMany).not.toHaveBeenCalled();
  });
  it('does not delete foreign files', async () => {
    db.media.updateMany.mockResolvedValue({ count: 0 });
    const { DELETE } = await import('@/app/api/v1/medias/[id]/route');
    expect((await DELETE(new Request('http://local'), context)).status).toBe(404);
  });
  it('deletes owned files and returns a non-cacheable success', async () => {
    const { DELETE } = await import('@/app/api/v1/medias/[id]/route');
    const r = await DELETE(new Request('http://local'), context);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(db.media.updateMany).toHaveBeenCalledTimes(1);
  });
  it('rejects empty filenames through the real handler', async () => {
    const { PATCH } = await import('@/app/api/v1/medias/[id]/route');
    const r = await PATCH(
      new Request('http://local', { method: 'PATCH', body: JSON.stringify({ name: '' }) }),
      context,
    );
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ code: 'invalidName' });
  });
  it('rejects a malformed rename body without updating the file', async () => {
    const { PATCH } = await import('@/app/api/v1/medias/[id]/route');
    const r = await PATCH(new Request('http://local', { method: 'PATCH', body: '{' }), context);
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ code: 'invalidInput' });
    expect(db.media.update).not.toHaveBeenCalled();
  });
  it('lists the signed-in owner’s library through the real handler', async () => {
    const { GET } = await import('@/app/api/v1/medias/route');
    const r = await GET(new Request('http://local/api/v1/medias?type=image'), {
      params: Promise.resolve({}),
    });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect((await r.json()).files).toEqual([expect.objectContaining({ id: '1' })]);
    expect(db.media.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ user_id: 10n }) }),
    );
  });
  it('lists the months of the signed-in owner through the real handler', async () => {
    db.media.groupBy.mockResolvedValue([]);
    const { GET } = await import('@/app/api/v1/medias/months/route');
    const r = await GET(new Request('http://local/api/v1/medias/months'), {
      params: Promise.resolve({}),
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ months: [] });
    expect(db.media.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ user_id: 10n }) }),
    );
  });
  it('shares a file and returns its public links', async () => {
    const { POST } = await import('@/app/api/v1/medias/[id]/share/route');
    const r = await POST(new Request('http://local', { method: 'POST' }), context);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.file.shared).toBe(true);
    expect(body.shareUrl).toBe(`https://pixb.test${body.file.links.share}`);
    expect(body.rawUrl).toBe(`https://pixb.test${body.file.links.original}`);
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { is_shared: true } }),
    );
  });
  it('stops sharing a file and rotates its public address', async () => {
    db.media.findFirst.mockResolvedValue(file({ is_shared: true }));
    const { DELETE } = await import('@/app/api/v1/medias/[id]/share/route');
    const r = await DELETE(new Request('http://local', { method: 'DELETE' }), context);
    expect(r.status).toBe(200);
    expect((await r.json()).file.shared).toBe(false);
    expect(db.media.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          is_shared: false,
          uid: 'new-public-uid',
          share_password_digest: null,
          share_expires_at: null,
        },
      }),
    );
  });
  it('requires write scope before an API key can share a file', async () => {
    auth.getApiKeyFromRequest.mockResolvedValue({ user: { id: 10n }, apiKey: { id: 1n } });
    auth.apiKeyHasScope.mockReturnValue(false);
    const { POST } = await import('@/app/api/v1/medias/[id]/share/route');
    const r = await POST(
      new Request('http://local', { method: 'POST', headers: { authorization: 'Bearer key' } }),
      context,
    );
    expect(r.status).toBe(403);
    expect(db.media.update).not.toHaveBeenCalled();
  });
  it('hides unexpected failures behind a generic non-cacheable error', async () => {
    db.media.findFirst.mockRejectedValue(new Error('connection reset at 10.0.0.5'));
    const { GET } = await import('@/app/api/v1/medias/[id]/route');
    const r = await GET(new Request('http://local'), context);
    expect(r.status).toBe(500);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(await r.json()).toEqual({ message: 'Request failed', code: 'requestFailed' });
  });
  it('returns a valid owner-facing file object through the real handler', async () => {
    const { GET } = await import('@/app/api/v1/medias/[id]/route');
    const r = await GET(new Request('http://local'), context);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({
      file: { id: '1', name: 'photo.jpg', collections: ['3'] },
    });
  });
});

describe('Live Photos', () => {
  it('are one file with one size, and an address for the clip', () => {
    const plain = libraryFile(file());
    expect(plain).toMatchObject({ size: '125', links: { live: null } });
    expect(libraryFile({ ...file(), live_clip: { size: 75n } })).toMatchObject({
      size: '200',
      links: { live: '/live/old-public-uid' },
    });
  });
  it('join and leave collections as their photo, also when only the clip is named', async () => {
    // The first question is which of the files are clips.
    db.media.findMany.mockResolvedValueOnce([{ id: 2n, live_photo_id: 1n }]);
    await collectionMembership(10n, 3n, ['1', '2'], true);
    expect(db.collectionMedia.createMany).toHaveBeenCalledWith({
      data: [{ collection_id: 3n, media_id: 1n, user_id: 10n }],
      skipDuplicates: true,
    });
  });
});

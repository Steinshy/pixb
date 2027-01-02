import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeImmich, type FakeImmich } from './fakeImmich';

type Row = Record<string, unknown>;
// In-memory tables that apply the same filters as the real queries.
const db = vi.hoisted(() => {
  const tables = { import: [] as Row[], media: [] as Row[], collection: [] as Row[] };
  const members = new Map<bigint, Set<bigint>>();
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([key, wanted]) => {
      if (key === 'OR') return (wanted as Row[]).some((part) => matches(row, part));
      const value = row[key];
      if (!wanted || typeof wanted !== 'object' || wanted instanceof Date) return value === wanted;
      const {
        in: any,
        hasSome,
        lte,
        lt,
        gte,
      } = wanted as Record<string, unknown> & {
        in?: unknown[];
        hasSome?: unknown[];
      };
      if (any) return any.includes(value);
      if (hasSome) return hasSome.some((item) => (value as unknown[]).includes(item));
      if (value === null || value === undefined) return false;
      return (
        (lte === undefined || value <= lte!) &&
        (lt === undefined || value < lt!) &&
        (gte === undefined || value >= gte!)
      );
    });
  const table = (rows: Row[]) => ({
    findFirst: async ({ where }: { where: Row }) => {
      const row = rows.find((item) => matches(item, where));
      return row ? { ...row } : null;
    },
    findMany: async ({ where }: { where: Row }) => rows.filter((item) => matches(item, where)),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = rows.filter((item) => matches(item, where));
      for (const row of found)
        for (const [key, value] of Object.entries(data)) {
          const { increment, push } = (value ?? {}) as { increment?: number; push?: unknown };
          if (increment) row[key] = (row[key] as number) + increment;
          else if (typeof push === 'string') row[key] = [...(row[key] as string[]), push];
          else row[key] = structuredClone(value);
        }
      for (const row of found)
        if (row.state && row.state !== 'running' && (row.secret !== null || row.lease_id !== null))
          throw new Error('imports_secret_check');
      return { count: found.length };
    },
  });
  const user = { id: 1n, quota: 0, cached_quota_used: 0n };
  const owner = vi.fn(async () => ({ ...user }));
  return {
    tables,
    members,
    user,
    owner,
    settings: { immichUrl: '', maxUploadSize: 0 },
    client: {
      import: table(tables.import),
      media: {
        ...table(tables.media),
        groupBy: async ({ where }: { where: Row }) =>
          tables.media.filter((item) => matches(item, where)),
      },
      collection: {
        ...table(tables.collection),
        create: async ({ data }: { data: Row }) => {
          const row = { ...data, id: BigInt(tables.collection.length + 1) };
          tables.collection.push(row);
          return row;
        },
      },
      user: { findUniqueOrThrow: owner },
    },
  };
});
vi.mock('@/lib/db/prisma', () => ({ prisma: db.client }));
vi.mock('@/lib/server/instance', () => ({
  getInstanceSettings: async () => db.settings,
  invalidateSettingsCache: () => {},
}));
const folder = vi.hoisted(() => ({ path: '' }));
vi.mock('@/lib/server/storagePaths', () => ({ getTusStorageDir: async () => folder.path }));
const capacity = vi.hoisted(() => vi.fn(async (_directory: string, _bytes: number) => {}));
vi.mock('@/lib/server/storageStatus', async (original) => ({
  ...(await original<typeof import('@/lib/server/storageStatus')>()),
  assertStorageCapacity: capacity,
}));
// Pauses between two tries are over at once; the long wait for a cancelled one isn't.
const sleep = vi.hoisted(() =>
  vi.fn((_ms: number, _value: undefined, { ref = true }: { ref?: boolean }) =>
    ref ? Promise.resolve() : new Promise(() => {}),
  ),
);
vi.mock('node:timers/promises', () => ({ setTimeout: sleep }));
const membership = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server/library', async () => {
  class LibraryError extends Error {}
  return { LibraryError, collectionMembership: membership };
});
const create = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server/medias/create', () => ({ createMediaFromPath: create }));

import { encrypt } from '@/lib/server/encryption';
import { dropImport, startImports, stopImports, wakeImports } from '@/lib/server/imports/worker';
import { LibraryError } from '@/lib/server/library';
import { logger } from '@/lib/server/logger';
import { StorageError } from '@/lib/server/storageStatus';

const { owner } = db;
let server: FakeImmich;
const row = () => db.tables.import[0];
const keys = () => db.tables.media.flatMap(({ source_keys }) => source_keys);
const inAlbum = (name: string) => {
  const collection = db.tables.collection.find((item) => item.name === name);
  return [...(db.members.get(collection?.id as bigint) ?? [])].map(
    (id) => (db.tables.media.find((media) => media.id === id)!.source_keys as string[])[0],
  );
};

/** What the real one does, on the tables above. */
async function store(
  user: typeof db.user,
  source: string,
  name: string,
  mime: string,
  options: Row,
) {
  const content = await readFile(source, 'utf8');
  if (!content) return { error: { message: 'Invalid file size', status: 422 } };
  if (user.quota && content.length > 5)
    return { error: { message: 'Quota exceeded', status: 400 } };
  await rm(source);
  const media = {
    id: BigInt(db.tables.media.length + 1),
    user_id: user.id,
    filename: name,
    mime_type: mime,
    size: BigInt(content.length),
    content_hash: options.contentHash,
    source_keys: [options.sourceKey],
    captured_at: options.serviceDate,
    is_favorite: options.isFavorite,
    created_at: new Date(),
    deleted_at: null,
  };
  db.tables.media.push(media);
  return { data: media };
}
const hash = (content: string) => createHash('sha256').update(content).digest('hex');
const photos = (...ids: string[]) => ids.map((id) => ({ id, content: `photo ${id}` }));

function begin(fields: Row = {}) {
  db.tables.import.length = 0;
  db.tables.import.push({
    id: 7n,
    user_id: 1n,
    source: 'immich',
    state: 'running',
    address: server.address,
    secret: encrypt('my-key'),
    cursor: {},
    total: 0,
    added: 0,
    existing: 0,
    failed: 0,
    problems: [],
    error: null,
    attempts: 0,
    run_after: new Date(0),
    lease_id: null,
    locked_until: null,
    created_at: new Date(Date.now() - 1000),
    finished_at: null,
    ...fields,
  });
}
/** Runs it until it ends, or until this try is over. */
async function work() {
  row().run_after = new Date(0);
  const before = row().attempts;
  startImports();
  await vi.waitFor(() => {
    const again = row().lease_id === null && (row().run_after as Date).getTime() > 0;
    if (row().state === 'running' && !again) throw new Error(`still running, ${before}`);
  }, 5000);
  await stopImports();
}

beforeEach(async () => {
  vi.stubEnv('ENCRYPTION_KEY', 'a-made-up-key-of-at-least-32-characters');
  server = await fakeImmich();
  folder.path = await mkdtemp(path.join(tmpdir(), 'pixb-import-'));
  db.tables.media.length = 0;
  db.tables.collection.length = 0;
  db.members.clear();
  Object.assign(db.user, { quota: 0, cached_quota_used: 0n });
  Object.assign(db.settings, { immichUrl: server.address, maxUploadSize: 0 });
  create.mockReset().mockImplementation(store);
  owner.mockReset().mockImplementation(async () => ({ ...db.user }));
  capacity.mockReset().mockResolvedValue();
  membership.mockReset().mockImplementation(async (_user, id: bigint, ids: string[]) => {
    const set = db.members.get(id) ?? new Set();
    for (const item of ids) set.add(BigInt(item));
    db.members.set(id, set);
  });
  begin();
});
afterEach(async () => {
  await stopImports();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await server.close();
  // Whatever happened, no download stays behind.
  expect(await readdir(folder.path)).toEqual([]);
  await rm(folder.path, { recursive: true, force: true });
});

describe('importing from Immich', () => {
  it.each([
    ['a drawing, whose type Immich calls by another name', 'a.svg', 'image/svg', 'image/svg+xml'],
    ['a name PixB knows no type for', 'a.jxl', 'image/jxl', 'image/jxl'],
  ])('gives %s the right type', async (_, name, theirs, type) => {
    server.assets = [{ id: 'a', originalFileName: name, originalMimeType: theirs, content: 'a' }];
    await work();
    expect(create.mock.calls.map((call) => call.slice(2, 4))).toEqual([[name, type]]);
  });

  it('brings over files with their date and favorite, albums, archive and Live Photo clips', async () => {
    server.assets = [
      { id: 'a', content: 'photo a', isFavorite: true, livePhotoVideoId: 'clip' },
      {
        id: 'clip',
        content: 'moving a',
        visibility: 'hidden',
        originalFileName: 'a.mov',
        originalMimeType: 'video/quicktime',
        fileCreatedAt: '2001-01-01T00:00:00.000Z',
      },
      { id: 'old', content: 'archived', visibility: 'archive' },
      { id: 'private', content: 'locked', visibility: 'locked' },
      { id: 'theirs', content: 'partner', ownerId: 'someone' },
      { id: 'bin', content: 'trash', isTrashed: true },
      { id: 'lost', content: 'offline', isOffline: true },
    ];
    server.albums = [
      { id: '1', albumName: ' Summer/2020 ', description: 'Sea', assets: ['a', 'old', 'theirs'] },
      { id: '2', albumName: 'Empty', assets: [] },
      { id: '3', albumName: ' ', assets: ['a'] },
    ];
    await work();
    expect(row()).toMatchObject({
      state: 'done',
      secret: null,
      error: null,
      total: 3,
      added: 3,
      existing: 0,
      failed: 0,
      problems: [],
      cursor: { phase: 'albums', unsettled: false },
    });
    expect(row().finished_at).toBeInstanceOf(Date);
    const taken = new Date('2020-05-01T10:00:00Z');
    expect(db.tables.media).toMatchObject([
      { source_keys: ['immich:a'], filename: 'a.jpg', is_favorite: true, captured_at: taken },
      { source_keys: ['immich:clip'], filename: 'a.mov', is_favorite: true, captured_at: taken },
      { source_keys: ['immich:old'], is_favorite: false },
    ]);
    expect(db.tables.collection).toMatchObject([{ name: 'Summer-2020', description: 'Sea' }]);
    expect(inAlbum('Summer-2020')).toEqual(['immich:a', 'immich:clip', 'immich:old']);
    expect(new Set(server.searches().map(({ visibility }) => visibility))).toEqual(
      new Set(['timeline', 'archive']),
    );
  });

  it('brings over files Immich has not read the details of yet', async () => {
    server.assets = [...photos('a'), { id: 'unread', content: 'unread', exifInfo: null }];
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['a', 'unread'] }];
    await work();
    expect(row()).toMatchObject({ state: 'done', total: 2, added: 2, problems: [] });
    expect(inAlbum('Summer')).toEqual(['immich:a', 'immich:unread']);
  });

  it('ends quietly with an empty Immich', async () => {
    await work();
    expect(row()).toMatchObject({ state: 'done', total: 0, added: 0 });
  });

  it('downloads nothing again the next time, and joins the same collection', async () => {
    server.assets = photos('a', 'b');
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['a', 'b'] }];
    await work();
    server.requests.length = 0;
    await new Promise((resolve) => setTimeout(resolve, 5));
    begin({ created_at: new Date() });
    await work();
    expect(row()).toMatchObject({ state: 'done', total: 2, added: 0, existing: 2 });
    expect(server.downloads()).toEqual([]);
    expect(db.tables.collection).toHaveLength(1);
  });

  it('keeps the file that is already here, and still puts it in its albums', async () => {
    const mine = (id: bigint, content: string, source_keys: string[]) => ({
      id,
      user_id: 1n,
      size: BigInt(content.length),
      content_hash: hash(content),
      source_keys,
      created_at: new Date(0),
      deleted_at: null,
    });
    db.tables.media.push(mine(1n, 'photo a', []), mine(2n, 'photo b', ['immich:before']));
    server.assets = photos('a', 'b');
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['a', 'b'] }];
    await work();
    expect(row()).toMatchObject({ added: 0, existing: 2, total: 2, problems: [] });
    expect(keys()).toEqual(['immich:a', 'immich:before', 'immich:b']);
    expect(inAlbum('Summer')).toEqual(['immich:a', 'immich:before']);
    expect(server.downloads()).toEqual(['a', 'b']);
    // Both are known from now on, also after a restart: nothing comes over again.
    server.requests.length = 0;
    db.members.clear();
    begin({ cursor: { phase: 'albums', counts: { total: 2, existing: 2 } } });
    await work();
    expect(row()).toMatchObject({ state: 'done', existing: 2, problems: [] });
    expect(inAlbum('Summer')).toEqual(['immich:a', 'immich:before']);
    expect(server.downloads()).toEqual([]);
  });

  it('leaves out a file deleted here while the import runs', async () => {
    server.assets = photos('a', 'b');
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['a', 'b'] }];
    create.mockImplementation(async (...args: Parameters<typeof store>) => {
      const result = await store(...args);
      db.tables.media[0].deleted_at = new Date();
      return result;
    });
    await work();
    expect(keys()).toEqual(['immich:a', 'immich:b']);
    expect(inAlbum('Summer')).toEqual(['immich:b']);
    expect(row()).toMatchObject({ added: 2, problems: [] });
  });

  it('finds the files that slipped between two pages, and says so when they keep coming', async () => {
    server.assets = photos('a');
    let listed = 0;
    server.intercept = (url) => {
      if (url.endsWith('/metadata') && ++listed === 5) server.assets.push(...photos('late'));
      return false;
    };
    await work();
    expect(keys()).toEqual(['immich:a', 'immich:late']);
    expect(row()).toMatchObject({ total: 2, added: 2, cursor: { unsettled: false, pass: 3 } });

    begin();
    server.intercept = (url) => {
      if (url.endsWith('/original')) server.assets.push(...photos(`new${server.assets.length}`));
      return false;
    };
    server.assets.push(...photos('first'));
    await work();
    expect(row()).toMatchObject({ state: 'done', cursor: { unsettled: true, pass: 3 } });
  });
});

describe('files that cannot come over', () => {
  it('goes on without them and says why', async () => {
    db.settings.maxUploadSize = 1;
    server.assets = [
      { id: 'big', content: 'x'.repeat(1024 * 1024 + 1) },
      { id: 'silent', content: 'x' },
      { id: 'empty', content: '' },
      { id: 'broken', content: 'broken' },
      { id: 'live', content: 'live', livePhotoVideoId: 'nothing' },
    ];
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['broken', 'live'] }];
    server.intercept = (url, response) =>
      url.includes('/broken/')
        ? response.writeHead(500).end()
        : url.includes('/silent/')
          ? // Without saying how large it is.
            (response.write('x'.repeat(1024 * 1024)), response.end('x'))
          : false;
    await work();
    expect(row()).toMatchObject({
      state: 'done',
      total: 6,
      added: 1,
      failed: 5,
      problems: [
        { name: 'big.jpg', reason: 'tooLarge' },
        { name: 'silent.jpg', reason: 'tooLarge' },
        { name: 'empty.jpg', reason: 'refused' },
        { name: 'broken.jpg', reason: 'unavailable' },
        { name: 'live.jpg', reason: 'unavailable' },
        { name: 'Summer', reason: 'albumIncomplete' },
      ],
    });
    expect(inAlbum('Summer')).toEqual(['immich:live']);
    // Tried twice in each of the two passes.
    expect(server.downloads().filter((id) => id === 'broken')).toHaveLength(4);
  });

  it('skips a file PixB can never save, and brings over the ones after it', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const trouble = new Error('bug');
    server.assets = photos('a', 'cursed', 'b');
    create.mockImplementation(async (...args: Parameters<typeof store>) => {
      if (args[2] === 'cursed.jpg') throw trouble;
      return store(...args);
    });
    await work();
    expect(row()).toMatchObject({
      state: 'done',
      secret: null,
      added: 2,
      failed: 1,
      problems: [{ name: 'cursed.jpg', reason: 'refused' }],
    });
    expect(keys()).toEqual(['immich:a', 'immich:b']);
    expect(warn).toHaveBeenCalledWith({ importId: '7', error: trouble }, expect.any(String));
    warn.mockRestore();
  });

  it('keeps a hundred names, and room for the albums', async () => {
    server.assets = Array.from({ length: 120 }, (_, index) => ({ id: `e${index}`, content: '' }));
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['e1'] }];
    await work();
    expect(row().failed).toBe(120);
    expect(row().problems).toHaveLength(101);
    expect((row().problems as Row[]).at(-1)).toEqual({ name: 'Summer', reason: 'albumIncomplete' });
  });

  it('names at most a hundred incomplete albums', async () => {
    server.assets = [{ id: 'empty', content: '' }];
    server.albums = Array.from({ length: 105 }, (_, index) => ({
      id: `${index}`,
      albumName: `Album ${index}`,
      assets: ['empty'],
    }));
    await work();
    const incomplete = (row().problems as Row[]).filter(({ reason }) => reason !== 'refused');
    expect(incomplete).toHaveLength(100);
  });

  it('tells a file over the upload limit from one PixB refuses', async () => {
    server.assets = photos('a');
    create.mockResolvedValue({ error: { message: 'File exceeds upload limit', status: 413 } });
    await work();
    expect(row()).toMatchObject({ state: 'done', added: 0, failed: 1 });
    expect(row().problems).toEqual([{ name: 'a.jpg', reason: 'tooLarge' }]);
  });

  it('gives a second chance to a file Immich refused once', async () => {
    server.assets = photos('a');
    let refused = false;
    server.intercept = (url, response) =>
      url.endsWith('/original') && !refused
        ? ((refused = true), response.writeHead(429).end())
        : false;
    await work();
    expect(row()).toMatchObject({ state: 'done', added: 1, failed: 0 });
  });

  it('skips an album whose collection disappears at that moment, and reports any other trouble', async () => {
    server.assets = photos('a');
    server.albums = [{ id: '1', albumName: 'Summer', assets: ['a'] }];
    membership.mockRejectedValueOnce(new (LibraryError as unknown as new () => Error)());
    await work();
    expect(row()).toMatchObject({
      state: 'done',
      problems: [{ name: 'Summer', reason: 'albumIncomplete' }],
    });
    begin();
    membership.mockRejectedValueOnce(new Error('database'));
    await work();
    expect(row()).toMatchObject({ state: 'running', lease_id: null });
    await work();
    expect(row()).toMatchObject({ state: 'done', problems: [], added: 1 });
  });
});

describe('imports that end early', () => {
  it.each([
    [401, 'keyRefused'],
    [403, 'permissionMissing'],
  ])('erases the key when Immich answers %s midway', async (status, error) => {
    server.assets = photos('a', 'b');
    server.intercept = (url, response) =>
      url.includes('/b/') ? response.writeHead(status).end() : false;
    await work();
    expect(row()).toMatchObject({ state: 'failed', error, secret: null, added: 1 });
  });
  it('ends at once when Immich has become a version PixB does not work with', async () => {
    server.version = { major: 99, minor: 0, patch: 0 };
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'unsupportedVersion', secret: null });
    expect(server.downloads()).toEqual([]);
  });
  it('never sends the key to another address than the one it was typed for', async () => {
    db.settings.immichUrl = 'http://elsewhere.example.com';
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'addressChanged', secret: null });
    expect(server.requests).toEqual([]);
  });
  it('asks for the key again when it can no longer be read', async () => {
    begin({ secret: 'not encrypted' });
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'keyRefused' });
    begin({ secret: null });
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'keyRefused' });
  });
  it('downloads nothing when it could not all fit, except what is here already', async () => {
    const gigabyte = 1024 ** 3;
    db.user.quota = 1;
    db.user.cached_quota_used = BigInt(gigabyte - 10);
    server.assets = [
      { id: 'a', content: 'abc', size: 30 },
      { id: 'b', content: 'abcd', size: 5 },
    ];
    await work();
    expect(row()).toMatchObject({
      state: 'failed',
      error: 'quotaExceeded',
      total: 2,
      cursor: { missing: 25 },
    });
    expect(server.downloads()).toEqual([]);
    db.tables.media.push({
      id: 1n,
      user_id: 1n,
      size: 30n,
      source_keys: [],
      deleted_at: null,
      created_at: new Date(0),
    });
    begin();
    await work();
    expect(row()).toMatchObject({ state: 'done', added: 2 });
  });
  it('says how much is missing when the library fills up midway', async () => {
    db.user.quota = 1;
    server.assets = [
      { id: 'a', content: 'abc' },
      { id: 'b', content: 'too much', size: 3 },
    ];
    create.mockImplementation(async (...args: Parameters<typeof store>) => {
      const result = await store(...args);
      db.user.cached_quota_used = BigInt(1024 ** 3 - 1);
      return result;
    });
    await work();
    expect(row()).toMatchObject({
      state: 'failed',
      error: 'quotaExceeded',
      cursor: { missing: 7 },
    });
  });
  it('stops when the disk is full', async () => {
    server.assets = photos('a');
    capacity.mockResolvedValueOnce().mockRejectedValueOnce(new StorageError('storageFull'));
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'storageFull', secret: null });
  });
  it('gives up after five tries that brought nothing', async () => {
    server.intercept = (_url, response) => response.writeHead(503).end();
    for (let attempt = 1; attempt < 5; attempt++) {
      await work();
      expect(row()).toMatchObject({ state: 'running', attempts: attempt, lease_id: null });
      expect(+(row().run_after as Date)).toBeGreaterThan(Date.now() + 20_000);
    }
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'unreachable', secret: null });
  });
  it.each([
    ['the storage', () => create.mockRejectedValue(new StorageError('storageUnavailable'))],
    [
      'the database',
      () => {
        create.mockRejectedValue(new Error('connection lost'));
        owner.mockResolvedValueOnce({ ...db.user }).mockResolvedValueOnce({ ...db.user });
        owner.mockResolvedValueOnce({ ...db.user }).mockRejectedValue(new Error('connection lost'));
      },
    ],
  ])('blames no file while %s is away, and gives up in the end', async (_what, breakIt) => {
    server.assets = photos('a', 'b');
    begin({ attempts: 3 });
    breakIt();
    await work();
    // A download alone is no progress, so the tries add up.
    expect(row()).toMatchObject({ state: 'running', attempts: 4, failed: 0, problems: [] });
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'interrupted', secret: null });
  });
  it('gives up on an import that keeps taking the server down, or fails for a reason of ours', async () => {
    begin({ attempts: 5 });
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'interrupted', secret: null });
    begin({ attempts: 4 });
    capacity.mockRejectedValue(new Error('bug'));
    await work();
    expect(row()).toMatchObject({ state: 'failed', error: 'interrupted' });
  });
});

describe('carrying on', () => {
  it('starts over at the page it was on, with exact counts, as long as files come over', async () => {
    server.pageSize = 2;
    server.assets = [...photos('a', 'b', 'c'), { id: 'd', content: '' }, ...photos('e', 'f')];
    let down = true;
    server.intercept = (url, response) => {
      if (url.includes('/f/') && down)
        server.intercept = (_url, answer) => answer.writeHead(503).end();
      return url.includes('/f/') && down ? response.writeHead(503).end() : false;
    };
    begin({ attempts: 3 });
    await work();
    expect(row()).toMatchObject({ state: 'running', attempts: 1, cursor: { page: 3 } });
    expect(row().secret).not.toBeNull();
    down = false;
    server.intercept = undefined;
    server.requests.length = 0;
    await work();
    expect(row()).toMatchObject({ state: 'done', total: 6, added: 5, existing: 0, failed: 1 });
    expect(row().problems).toEqual([{ name: 'd.jpg', reason: 'refused' }]);
    // Only the last file, and the empty one of the next pass.
    expect(server.downloads()).toEqual(['f', 'd']);
    expect(server.searches()[0]).toMatchObject({ visibility: 'timeline', page: 3 });
  });
  it('counts what a later pass had added before it was cut off', async () => {
    server.assets = photos('a', 'b');
    const media = { user_id: 1n, size: 1n, content_hash: null, deleted_at: null };
    db.tables.media.push(
      { ...media, id: 1n, source_keys: ['immich:a'], created_at: new Date(Date.now() - 500) },
      { ...media, id: 2n, source_keys: ['immich:b'], created_at: new Date() },
    );
    const counts = { total: 1, added: 1, existing: 0, failed: 0 };
    begin({
      cursor: {
        phase: 'files',
        pass: 2,
        visibility: 'timeline',
        page: 1,
        saved: Date.now() - 100,
        counts,
      },
    });
    await work();
    expect(row()).toMatchObject({ state: 'done', added: 2, total: 2, cursor: { pass: 3 } });
  });
  it('stops with the server without losing a try, and leaves the row as it was', async () => {
    server.assets = photos('a');
    const asked = new Promise<void>((resolve) => {
      server.intercept = (url) => (url.endsWith('/original') ? resolve() : false);
    });
    begin({ attempts: 2 });
    startImports();
    startImports();
    await asked;
    await stopImports();
    expect(row()).toMatchObject({
      state: 'running',
      attempts: 2,
      lease_id: null,
      locked_until: null,
    });
    server.intercept = undefined;
    await work();
    expect(row()).toMatchObject({ state: 'done', added: 1 });
  });
  it('counts its tries anew when it stopped after bringing something', async () => {
    server.assets = photos('a', 'b');
    const asked = new Promise<void>((resolve) => {
      server.intercept = (url) => (url.includes('/b/') ? resolve() : false);
    });
    begin({ attempts: 3 });
    startImports();
    await asked;
    await stopImports();
    expect(row()).toMatchObject({ state: 'running', attempts: 0, lease_id: null });
    expect(keys()).toEqual(['immich:a']);
  });
  it('carries on when saving its progress fails once', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    server.assets = photos('a');
    let answer = () => {};
    const asked = new Promise<void>((resolve) => {
      server.intercept = (url) =>
        url.endsWith('/original')
          ? new Promise((send) => {
              answer = () => send(false);
              resolve();
            })
          : false;
    });
    startImports();
    await asked;
    const error = new Error('connection reset');
    const update = vi.spyOn(db.client.import, 'updateMany').mockRejectedValueOnce(error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(warn).toHaveBeenCalledWith({ error }, 'Import heartbeat failed');
    answer();
    await vi.waitFor(() => expect(row().state).toBe('done'));
    expect(row()).toMatchObject({ added: 1 });
    update.mockRestore();
    warn.mockRestore();
  });
  it('outlives a database that goes away while an import ends', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const error = new Error('connection lost');
    const { updateMany } = db.client.import;
    const update = vi
      .spyOn(db.client.import, 'updateMany')
      .mockImplementationOnce(updateMany)
      .mockRejectedValue(error);
    startImports();
    await vi.waitFor(() =>
      expect(logged).toHaveBeenCalledWith({ error }, 'Import worker could not reach the database'),
    );
    expect(row().state).toBe('running');
    update.mockRestore();
    logged.mockRestore();
  });
  it('shows live counts, and drops the download when it is cancelled', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    server.assets = photos('a', 'b');
    const asked = new Promise<void>((resolve) => {
      server.intercept = (url) => (url.includes('/b/') ? resolve() : false);
    });
    startImports();
    await asked;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(row()).toMatchObject({ state: 'running', added: 1, total: 2, attempts: 1 });
    const cancelled = { state: 'cancelled', secret: null, lease_id: null, locked_until: null };
    Object.assign(row(), cancelled);
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(async () => expect(await readdir(folder.path)).toEqual([]));
    await stopImports();
    expect(row()).toMatchObject({ ...cancelled, added: 1 });
    expect(keys()).toEqual(['immich:a']);
  });
  it('stops at once when cancelled here, with its last numbers', async () => {
    server.assets = photos('a', 'b');
    const asked = new Promise<void>((resolve) => {
      server.intercept = (url) => (url.includes('/b/') ? resolve() : false);
    });
    startImports();
    await asked;
    expect(row().added).toBe(0);
    Object.assign(row(), { state: 'cancelled', secret: null, lease_id: null, locked_until: null });
    await dropImport(2n);
    expect(row().added).toBe(0);
    await dropImport(1n);
    expect(row()).toMatchObject({ state: 'cancelled', added: 1, total: 2, secret: null });
    expect(await readdir(folder.path)).toEqual([]);
    await stopImports();
    await dropImport(1n);
  });
  it('starts a new import when woken, and survives a database that is away', async () => {
    db.tables.import.length = 0;
    const failing = vi
      .spyOn(db.client.import, 'findFirst')
      .mockRejectedValueOnce(new Error('away'));
    startImports();
    await vi.waitFor(() => expect(failing).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 5));
    begin();
    wakeImports();
    await vi.waitFor(() => expect(row().state).toBe('done'));
    failing.mockRestore();
  });
  it('leaves a row another worker won, and does not start during a build', async () => {
    const lost = vi.spyOn(db.client.import, 'updateMany').mockResolvedValueOnce({ count: 0 });
    await work();
    expect(row().state).toBe('done');
    lost.mockRestore();
    begin();
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    startImports();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(row()).toMatchObject({ state: 'running', lease_id: null });
  });
});

// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportItem } from '@/lib/import/types';

type Sent = {
  item: ImportItem;
  done: (id?: string | null) => void;
  fail: (cause: unknown) => void;
};
const uploader = vi.hoisted(() => ({
  open: [] as Sent[],
  most: 0,
  mostBytes: 0,
  created: 0,
  /** Answers at once; without it, each test answers for itself. */
  auto: null as null | ((item: ImportItem) => Promise<string | null>),
  createFails: 0,
}));
vi.mock('@/components/shelf/imports/importUploader', () => ({
  createImportUploader: async () => {
    if (uploader.createFails-- > 0) throw new TypeError('Failed to fetch');
    uploader.created++;
    let closed = false;
    return {
      send: (item: ImportItem, _data: Blob, onProgress: (bytes: number) => void) =>
        new Promise<string | null>((resolve, reject) => {
          if (closed) throw new Error('Import stopped');
          const settle = () => (uploader.open = uploader.open.filter((sent) => sent !== entry));
          const entry: Sent = {
            item,
            done: (id = `new-${item.key}`) => (settle(), resolve(id)),
            fail: (cause) => (settle(), reject(cause)),
          };
          uploader.open.push(entry);
          uploader.most = Math.max(uploader.most, uploader.open.length);
          uploader.mostBytes = Math.max(
            uploader.mostBytes,
            uploader.open.reduce((total, sent) => total + sent.item.size, 0),
          );
          onProgress(Math.floor(item.size / 2));
          if (uploader.auto) uploader.auto(item).then(entry.done, entry.fail);
        }),
      close: () => {
        closed = true;
        uploader.open.forEach((sent) => sent.fail(new Error('Import stopped')));
      },
    };
  },
}));
import { createImportPauses } from '@/components/shelf/imports/importPauses';
import { createImportRun } from '@/components/shelf/imports/importRun';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** What PixB knows, answering the few requests an import makes. */
const pixb = {
  files: [] as { id: string; size: number; hash: string }[],
  collections: [] as { id: string; name: string; description?: string; members: string[] }[],
  deleted: new Set<string>(),
  account: '1' as string | null,
  down: false,
  refuse: null as null | ((url: string, method: string) => Response | null),
  calls: [] as string[],
};
async function server(url: string, { method = 'GET', body }: RequestInit = {}) {
  pixb.calls.push(`${method} ${url.replace('/api/v1/', '')}`);
  if (pixb.down) throw new TypeError('Failed to fetch');
  const refusal = pixb.refuse?.(url, method);
  if (refusal) return refusal;
  const data = body ? JSON.parse(String(body)) : {};
  if (url === '/api/v1/user')
    return pixb.account
      ? answer(200, { id: pixb.account })
      : answer(401, { message: 'Unauthorized' });
  if (url === '/api/v1/medias/duplicates') {
    expect(data.files.length).toBeLessThanOrEqual(200);
    if (data.files.some((file: { size: number }) => !file.size))
      return answer(422, { code: 'invalidInput' });
    return answer(200, {
      matches: data.files.map(
        (file: { size: number; hash?: string }) =>
          pixb.files.find(
            (known) => known.size === file.size && (!file.hash || known.hash === file.hash),
          ) ?? null,
      ),
    });
  }
  const [, id, part] = /collections\/(\w+)(\/members)?/.exec(url) ?? [];
  if (!id && method === 'POST') {
    const collection = { id: `c${pixb.collections.length + 1}`, name: data.name, members: [] };
    pixb.collections.push(collection);
    return answer(201, { collection });
  }
  if (!id) {
    const query = new URL(url, 'http://pixb').searchParams;
    const page = Number(query.get('page'));
    const found = pixb.collections.filter(({ name }) => name.includes(query.get('q')!));
    return answer(200, {
      collections: found.slice((page - 1) * 40, page * 40),
      hasMore: page * 40 < found.length,
    });
  }
  const collection = pixb.collections.find((candidate) => candidate.id === id);
  if (!collection) return answer(404, { code: 'collectionNotFound' });
  if (!part) {
    collection.description = data.description;
    return answer(200, { collection });
  }
  expect(data.ids.length).toBeLessThanOrEqual(200);
  if (data.ids.some((file: string) => pixb.deleted.has(file)))
    return answer(404, { code: 'notFound' });
  collection.members.push(...data.ids);
  return answer(200, {});
}

const photo = (key: string, more: Partial<ImportItem> = {}): ImportItem => ({
  key,
  name: `${key}.jpg`,
  size: key.length,
  crc32: 1,
  open: async () => new Blob([key]),
  favorite: false,
  albums: [],
  ...more,
});
const photos = (count: number, more: Partial<ImportItem> = {}) =>
  Array.from({ length: count }, (_, index) => photo(`photo-${index}`, more));
const network = new Error('tus: failed to upload chunk, response code: n/a, response text: n/a)');
const refusedWith = (status: number, text: string) =>
  new Error(
    `tus: unexpected response, response code: ${status}, response text: ${text}, request id: n/a)`,
  );

const refresh = vi.fn();
let run: ReturnType<typeof createImportRun>;
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const until = async (state: string) => {
  for (let step = 0; step < 400 && run.progress().state !== state; step++) await settle(250);
  expect(run.progress().state).toBe(state);
};
const start = (items: ImportItem[], albums = [] as { name: string; description?: string }[]) =>
  run.start(
    '1',
    items,
    albums.map((album) => ({ ...album, count: 1 })),
  );
const leave = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(async () => {
  // Loaded before the clock is replaced.
  await Promise.all([import('@noble/hashes/sha2.js'), import('@noble/hashes/utils.js')]);
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(server));
  Object.assign(uploader, { open: [], most: 0, mostBytes: 0, created: 0, createFails: 0 });
  uploader.auto = async (item) => `new-${item.key}`;
  Object.assign(pixb, {
    files: [],
    collections: [],
    deleted: new Set(),
    account: '1',
    down: false,
    refuse: null,
    calls: [],
  });
  refresh.mockReset();
  run = createImportRun(refresh);
});
afterEach(() => {
  run.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('import run', () => {
  it('is over at once with nothing to add', async () => {
    start([]);
    await until('done');
    expect(run.progress()).toMatchObject({ total: 0, added: 0, failed: 0 });
    expect(pixb.calls).toEqual([]);
  });

  it.each([1, 200, 201, 10_000])('adds %i files, a few at a time', async (count) => {
    const heard = vi.fn();
    const quiet = run.subscribe(heard);
    start(photos(count));
    expect(leave()).toBe(true);
    await until('done');
    expect(run.progress()).toMatchObject({ total: count, added: count, existing: 0, failed: 0 });
    expect(run.progress().bytesDone).toBe(run.progress().bytesTotal);
    expect(uploader.most).toBeLessThanOrEqual(6);
    expect(pixb.calls).toHaveLength(Math.ceil(count / 200));
    expect(leave()).toBe(false);
    expect(heard).toHaveBeenCalled();
    quiet();
  });

  it('refreshes the library now and then, and once at the end', async () => {
    uploader.auto = (item) =>
      new Promise((resolve) => setTimeout(() => resolve(`new-${item.key}`), 1000));
    start(photos(150));
    await settle(14_900);
    expect(refresh).not.toHaveBeenCalled();
    await settle(1_500);
    expect(refresh).toHaveBeenCalledTimes(1);
    await until('done');
    const total = refresh.mock.calls.length;
    expect(total).toBeGreaterThan(1);
    expect(total).toBeLessThanOrEqual(4);
    await settle(40_000);
    expect(refresh).toHaveBeenCalledTimes(total);
  });

  it('refreshes once, at the end, for someone who loaded more of the library', async () => {
    uploader.auto = (item) =>
      new Promise((resolve) => setTimeout(() => resolve(`new-${item.key}`), 1000));
    const release = run.holdRefresh('scrolled');
    start(photos(150));
    await settle(20_000);
    expect(run.progress().state).toBe('running');
    expect(refresh).not.toHaveBeenCalled();
    await until('done');
    await settle(40_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    release();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('still waits at the end for someone who loaded more and is busy', async () => {
    run.holdRefresh('scrolled');
    const release = run.holdRefresh();
    start(photos(5));
    await until('done');
    await settle(40_000);
    expect(refresh).not.toHaveBeenCalled();
    release();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('leaves the library alone while someone is busy in it', async () => {
    const release = run.holdRefresh();
    const releaseViewer = run.holdRefresh();
    start(photos(5));
    await until('done');
    await settle(20_000);
    release();
    expect(refresh).not.toHaveBeenCalled();
    releaseViewer();
    expect(refresh).toHaveBeenCalledTimes(1);
    run.holdRefresh()();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('shows how far a large file is', async () => {
    uploader.auto = null;
    start([photo('large', { size: 1000 })]);
    await settle(500);
    expect(run.progress()).toMatchObject({ added: 0, bytesDone: 500, bytesTotal: 1000 });
    uploader.open[0].done();
    await until('done');
    expect(run.progress().bytesDone).toBe(1000);
  });

  it('opens large files one by one', async () => {
    const size = 700 * 1024 ** 2;
    start(photos(4, { size }));
    await until('done');
    expect(run.progress().added).toBe(4);
    expect(uploader.mostBytes).toBe(size);
  });

  it('skips what is already in the library, and still puts it in its albums', async () => {
    pixb.files = [
      { id: '70', size: 5, hash: hash('known') },
      { id: '71', size: 5, hash: hash('other') },
    ];
    start([photo('known', { albums: ['Rome'] }), photo('fresh', { albums: ['Rome'] })]);
    await until('done');
    expect(run.progress()).toMatchObject({ added: 1, existing: 1, failed: 0 });
    expect(pixb.collections).toMatchObject([{ name: 'Rome', members: ['70', 'new-fresh'] }]);
  });

  it('names a file it can neither compare nor send, and goes on', async () => {
    const lost = () => {
      throw new DOMException('gone', 'NotReadableError');
    };
    const unreadable = Object.assign(new Blob(['photo-2']), {
      slice: lost,
      stream: lost,
      arrayBuffer: lost,
    });
    pixb.files = [{ id: 'old', size: 7, hash: hash('photo-3') }];
    start([
      photo('photo-1', { open: async () => lost() }),
      photo('photo-2', { open: async () => unreadable }),
      photo('photo-3'),
    ]);
    await until('done');
    expect(run.progress()).toMatchObject({ added: 0, existing: 1, failed: 2 });
    expect(run.progress().problems).toEqual([
      { name: 'photo-1.jpg', reason: 'unreadable' },
      { name: 'photo-2.jpg', reason: 'unreadable' },
    ]);
  });

  it('refuses to guess when PixB cannot say what is already there', async () => {
    pixb.refuse = (url) =>
      url.endsWith('duplicates') ? answer(500, { code: 'requestFailed' }) : null;
    start(photos(3));
    await until('done');
    expect(run.progress()).toMatchObject({ added: 0, failed: 3 });
    expect(run.progress().problems[0]).toEqual({ name: 'photo-0.jpg', reason: 'uploadRefused' });
    expect(uploader.open).toEqual([]);
    pixb.refuse = null;
    run.retryFailed();
    await until('done');
    expect(run.progress()).toMatchObject({ total: 3, added: 3, failed: 0, problems: [] });
    expect(run.progress().bytesDone).toBe(run.progress().bytesTotal);
  });

  it('names the files it could not add, and goes on with the others', async () => {
    uploader.auto = async (item) => {
      if (item.key === 'huge') throw refusedWith(413, 'File exceeds upload limit');
      return item.key;
    };
    start([
      photo('empty', { size: 0 }),
      photo('huge'),
      photo('gone', {
        open: async () => {
          throw new DOMException('moved', 'NotReadableError');
        },
      }),
      photo('fine'),
    ]);
    await until('done');
    expect(run.progress()).toMatchObject({ added: 1, failed: 3 });
    expect(new Set(run.progress().problems)).toEqual(
      new Set([
        { name: 'empty.jpg', reason: 'fileEmpty' },
        { name: 'huge.jpg', reason: 'fileTooLarge' },
        { name: 'gone.jpg', reason: 'unreadable' },
      ]),
    );
    expect(pixb.calls.filter((call) => call.includes('user'))).toEqual([]);
  });

  it('lists the first hundred problems and counts them all', async () => {
    uploader.auto = async () => {
      throw refusedWith(422, 'File type not allowed');
    };
    start(photos(150));
    await until('done');
    expect(run.progress().failed).toBe(150);
    expect(run.progress().problems).toHaveLength(100);
    uploader.auto = async (item) => item.key;
    run.retryFailed();
    await until('done');
    expect(run.progress()).toMatchObject({ added: 150, failed: 0 });
  });

  it('gives up on a file that keeps failing while PixB answers', async () => {
    let tries = 0;
    uploader.auto = async () => {
      tries++;
      throw network;
    };
    start([photo('odd')]);
    await until('done');
    expect(tries).toBe(3);
    expect(run.progress().problems).toEqual([{ name: 'odd.jpg', reason: 'uploadFailed' }]);
  });

  it('asks for the ID of a file when the answer to its upload had none', async () => {
    uploader.auto = async (item) => {
      pixb.files.push({ id: '90', size: item.size, hash: hash(item.key) });
      return null;
    };
    start([photo('quiet', { albums: ['Rome'] })]);
    await until('done');
    expect(pixb.collections[0].members).toEqual(['90']);
  });
});

describe('import pauses', () => {
  it('waits for PixB to come back, without losing a file', async () => {
    uploader.auto = async (item) => {
      if (pixb.down) throw network;
      return item.key;
    };
    pixb.down = true;
    start(photos(20));
    await until('paused');
    expect(run.progress()).toMatchObject({ pause: 'offline', failed: 0 });
    expect(leave()).toBe(true);
    await settle(60_000);
    expect(run.progress().state).toBe('paused');
    pixb.down = false;
    await until('done');
    expect(run.progress()).toMatchObject({ added: 20, failed: 0, pause: null });
  });

  it('carries on when the device only thinks it lost its connection', async () => {
    uploader.auto = null;
    start([photo('slow')]);
    await settle(300);
    window.dispatchEvent(new Event('offline'));
    await settle(300);
    expect(run.progress().state).toBe('running');
    expect(pixb.calls).toContain('GET user');
    uploader.open[0].done();
    await until('done');
  });

  it.each(['checks the connection', 'finds out why a file failed'])(
    'pauses nothing when stopped while it %s',
    async (what) => {
      vi.useRealTimers();
      const replies: (() => void)[] = [];
      vi.stubGlobal(
        'fetch',
        () => new Promise((resolve) => replies.push(() => resolve(answer(503, {})))),
      );
      const heard = vi.fn();
      const pauses = createImportPauses('1', heard);
      const step = vi.fn(async () => {
        throw network;
      });
      const ended = what.startsWith('checks') ? null : pauses.attempt(step);
      if (!ended) window.dispatchEvent(new Event('offline'));
      const failed = ended && expect(ended).rejects.toBe(network);
      await vi.waitFor(() => expect(replies).toHaveLength(1));
      pauses.stop();
      replies[0]();
      await failed;
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(heard).not.toHaveBeenCalled();
      expect(step.mock.calls.length).toBeLessThanOrEqual(1);
    },
  );

  it('is not fooled by a proxy answering in place of PixB', async () => {
    uploader.auto = async (item) => {
      if (pixb.refuse) throw refusedWith(404, '404 page not found');
      return item.key;
    };
    pixb.refuse = () => new Response('404 page not found', { status: 404 });
    start(photos(3));
    await until('paused');
    expect(run.progress().pause).toBe('offline');
    pixb.refuse = () => new Response('{}', { status: 200 });
    await settle(15_000);
    expect(run.progress().pause).toBe('offline');
    pixb.refuse = null;
    await until('done');
    expect(run.progress()).toMatchObject({ added: 3, failed: 0 });
  });

  it('follows the connection of the device', async () => {
    uploader.auto = null;
    start([photo('slow')]);
    await settle(300);
    pixb.down = true;
    window.dispatchEvent(new Event('offline'));
    await until('paused');
    pixb.down = false;
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(run.progress().state).toBe('running');
    // The uploader kept the file and carries on with it by itself.
    expect(uploader.open).toHaveLength(1);
    uploader.open[0].done();
    await until('done');
    expect(run.progress().added).toBe(1);
  });

  it.each([
    ['quotaExceeded', refusedWith(403, 'Quota exceeded')],
    ['storageFull', refusedWith(507, 'storageFull')],
    ['storageUnavailable', refusedWith(503, 'storageUnavailable')],
  ])('waits for the user on %s', async (reason, cause) => {
    let full = true;
    uploader.auto = async (item) => {
      if (full) throw cause;
      return item.key;
    };
    start(photos(10));
    await until('paused');
    expect(run.progress().pause).toBe(reason);
    window.dispatchEvent(new Event('online'));
    await settle(120_000);
    expect(run.progress()).toMatchObject({ state: 'paused', pause: reason, failed: 0 });
    run.resume();
    await settle(1_000);
    expect(run.progress().pause).toBe(reason);
    full = false;
    run.resume();
    await until('done');
    expect(run.progress()).toMatchObject({ added: 10, failed: 0 });
  });

  it('waits when it is asked to slow down', async () => {
    let busy = true;
    uploader.auto = async (item) => {
      if (busy) throw refusedWith(429, 'Too many requests');
      return item.key;
    };
    start([photo('busy')]);
    await until('paused');
    busy = false;
    await until('done');
    expect(run.progress().added).toBe(1);
  });

  it('waits for the same person to sign in again', async () => {
    uploader.auto = async (item) => {
      if (pixb.account !== '1') throw refusedWith(401, 'Unauthorized');
      return item.key;
    };
    pixb.account = null;
    start(photos(3));
    await until('paused');
    expect(run.progress().pause).toBe('unauthorized');
    pixb.account = '2';
    run.resume();
    await settle(30_000);
    expect(run.progress().pause).toBe('unauthorized');
    pixb.account = '1';
    await until('done');
    expect(run.progress().added).toBe(3);
  });

  it('starts once the uploader itself could be loaded', async () => {
    uploader.createFails = 1;
    pixb.down = true;
    start(photos(2));
    await until('paused');
    pixb.down = false;
    await until('done');
    expect(run.progress().added).toBe(2);
  });

  it('says so when the uploader cannot be loaded at all', async () => {
    uploader.createFails = 9;
    start(photos(2));
    await until('done');
    expect(run.progress()).toMatchObject({ added: 0, failed: 2 });
  });
});

describe('import albums', () => {
  const album = { name: 'Rome', description: 'Spring' };

  it('makes each album once, with its description, and fills it in parts', async () => {
    start(photos(450, { albums: ['Rome'] }), [album]);
    await until('done');
    expect(pixb.collections).toHaveLength(1);
    expect(pixb.collections[0]).toMatchObject(album);
    expect(new Set(pixb.collections[0].members).size).toBe(450);
  });

  it('finds the collection of an earlier import behind others with a similar name', async () => {
    pixb.collections = Array.from({ length: 45 }, (_, index) => ({
      id: `c${index + 1}`,
      name: index === 44 ? 'Rome' : `Rome ${index}`,
      members: [],
    }));
    start([photo('one', { albums: ['Rome'] })], [album]);
    await until('done');
    expect(pixb.collections).toHaveLength(45);
    expect(pixb.collections[44]).toMatchObject({ members: ['new-one'] });
    expect(pixb.collections[44].description).toBeUndefined();
  });

  it('makes an album once, even when the answer to making it is lost', async () => {
    let lost = false;
    pixb.refuse = (url, method) => {
      if (lost || method !== 'POST' || !url.endsWith('collections')) return null;
      lost = true;
      pixb.collections.push({ id: 'c1', name: 'Rome', members: [] });
      throw new TypeError('Failed to fetch');
    };
    start([photo('one', { albums: ['Rome'] })], [album]);
    await until('done');
    expect(lost).toBe(true);
    expect(pixb.collections).toMatchObject([{ name: 'Rome', members: ['new-one'] }]);
    expect(run.progress().problems).toEqual([]);
  });

  it('leaves out a file deleted meanwhile, and only that one', async () => {
    pixb.deleted.add('new-photo-7');
    start(photos(30, { albums: ['Rome'] }), [album]);
    await until('done');
    expect(new Set(pixb.collections[0].members).size).toBe(29);
    expect(run.progress().problems).toEqual([]);
  });

  it('does not bring back a collection deleted meanwhile', async () => {
    uploader.auto = (item) =>
      new Promise((resolve) => setTimeout(() => resolve(`new-${item.key}`), 3_000));
    start(photos(100, { albums: ['Rome'] }), [album]);
    await settle(14_000);
    expect(pixb.collections).toHaveLength(1);
    pixb.collections = [];
    await until('done');
    expect(pixb.collections).toEqual([]);
    expect(run.progress()).toMatchObject({ added: 100, problems: [] });
  });

  it('still adds the files that arrive while an album is being filled', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('members')) await new Promise((resolve) => setTimeout(resolve, 5_000));
      return server(url, init);
    });
    uploader.auto = (item) =>
      new Promise((resolve) => setTimeout(() => resolve(`new-${item.key}`), 1_000));
    start(photos(120, { albums: ['Rome'] }), [album]);
    await until('done');
    expect(new Set(pixb.collections[0].members).size).toBe(120);
  });

  it('names an album it could not fill before a long list of files', async () => {
    pixb.refuse = (url) =>
      url.endsWith('members') ? answer(500, { code: 'requestFailed' }) : null;
    uploader.auto = async (item) => {
      if (item.key !== 'fine') throw refusedWith(422, 'File type not allowed');
      return item.key;
    };
    start([...photos(120), photo('fine', { albums: ['Rome'] })], [album]);
    await until('done');
    expect(run.progress().failed).toBe(120);
    expect(run.progress().problems).toHaveLength(101);
    expect(run.progress().problems[0]).toEqual({ name: 'Rome', reason: 'collectionAddFailed' });
  });

  it('says which album could not be filled, and tries it again', async () => {
    pixb.refuse = (url) =>
      url.endsWith('members') ? answer(500, { code: 'requestFailed' }) : null;
    start([photo('one', { albums: ['Rome'] })], [album]);
    await until('done');
    expect(run.progress()).toMatchObject({
      added: 1,
      failed: 0,
      problems: [{ name: 'Rome', reason: 'collectionAddFailed' }],
    });
    pixb.refuse = null;
    run.retryFailed();
    await until('done');
    expect(run.progress()).toMatchObject({ added: 1, problems: [] });
    expect(pixb.collections).toMatchObject([{ name: 'Rome', members: ['new-one'] }]);
  });

  describe('when PixB saved a file without saying which one it is', () => {
    let refusals = Infinity;
    beforeEach(() => {
      refusals = Infinity;
      uploader.auto = async ({ key }) => {
        pixb.files.push({ id: `saved-${key}`, size: key.length, hash: hash(key) });
        return null;
      };
      pixb.refuse = (url) =>
        url.endsWith('duplicates') && pixb.files.length && refusals-- > 0
          ? answer(500, { code: 'requestFailed' })
          : null;
    });

    it('says that its albums are incomplete, and completes them on the next try', async () => {
      start([photo('one', { albums: ['Rome', 'Spring'] })], [album]);
      await until('done');
      expect(run.progress()).toMatchObject({ added: 1, failed: 0 });
      expect(run.progress().problems).toEqual([
        { name: 'Rome', reason: 'collectionAddFailed' },
        { name: 'Spring', reason: 'collectionAddFailed' },
      ]);
      run.retryFailed();
      await until('done');
      expect(run.progress().problems).toHaveLength(2);
      refusals = 0;
      run.retryFailed();
      await until('done');
      expect(run.progress()).toMatchObject({ added: 1, failed: 0, problems: [] });
      expect(pixb.collections).toMatchObject([
        { name: 'Rome', members: ['saved-one'] },
        { name: 'Spring', members: ['saved-one'] },
      ]);
    });

    it('names an album once, however many of its files are missing', async () => {
      start(photos(150, { albums: ['Rome'] }), [album]);
      await until('done');
      expect(run.progress().added).toBe(150);
      expect(run.progress().problems).toEqual([{ name: 'Rome', reason: 'collectionAddFailed' }]);
    });

    it('looks again at the end before saying so', async () => {
      refusals = 3;
      start([photo('one', { albums: ['Rome'] })], [album]);
      await until('done');
      expect(run.progress()).toMatchObject({ added: 1, problems: [] });
      expect(pixb.collections).toMatchObject([{ name: 'Rome', members: ['saved-one'] }]);
    });

    it('has nothing to say about a file without an album', async () => {
      start([photo('one')]);
      await until('done');
      expect(run.progress()).toMatchObject({ added: 1, failed: 0, problems: [] });
    });

    it('forgets the albums of an import that was cleared', async () => {
      start([photo('one', { albums: ['Rome'] })], [album]);
      await until('done');
      run.clear();
      start([]);
      await until('done');
      expect(run.progress().problems).toEqual([]);
    });
  });
});

describe('stopping an import', () => {
  it('keeps what was added, in its albums', async () => {
    uploader.auto = null;
    start(photos(20, { albums: ['Rome'] }));
    await settle(300);
    uploader.open[0].done();
    await settle(300);
    run.stop();
    await until('done');
    expect(run.progress()).toMatchObject({ total: 20, added: 1, failed: 0, problems: [] });
    expect(pixb.collections).toMatchObject([{ name: 'Rome', members: ['new-photo-0'] }]);
    expect(refresh).toHaveBeenCalled();
    expect(leave()).toBe(false);
  });

  it('ends even when a file was still being unpacked', async () => {
    let unpacked = (_: Blob) => {};
    start([photo('packed', { open: () => new Promise((resolve) => (unpacked = resolve)) })]);
    await settle(300);
    run.stop();
    unpacked(new Blob(['packed']));
    await until('done');
    expect(run.progress()).toMatchObject({ added: 0, failed: 0 });
    expect(leave()).toBe(false);
  });

  it('opens no more files to compare', async () => {
    pixb.files = [{ id: 'old', size: 7, hash: 'other' }];
    const opened: string[] = [];
    let unpacked = (_: Blob) => {};
    const packed = (key: string) =>
      photo(key, {
        open: () => {
          opened.push(key);
          return new Promise((resolve) => (unpacked = resolve));
        },
      });
    start([packed('photo-1'), packed('photo-2')]);
    await settle(300);
    run.stop();
    unpacked(new Blob(['photo-1']));
    await until('done');
    expect(opened).toEqual(['photo-1']);
  });

  it('stops while paused, and can start again', async () => {
    pixb.account = null;
    uploader.auto = async () => {
      throw refusedWith(401, 'Unauthorized');
    };
    start(photos(3));
    await until('paused');
    start(photos(9));
    run.retryFailed();
    run.clear();
    expect(run.progress().total).toBe(3);
    run.stop();
    await until('done');
    run.stop();
    run.retryFailed();
    expect(run.progress()).toMatchObject({ state: 'done', added: 0 });
    run.clear();
    expect(run.progress()).toMatchObject({ state: 'idle', total: 0 });
    pixb.account = '1';
    uploader.auto = async (item) => item.key;
    start(photos(2));
    await until('done');
    expect(run.progress().added).toBe(2);
  });

  it('goes quiet when the page around it goes away', async () => {
    uploader.auto = null;
    start(photos(3, { albums: ['Rome'] }));
    await settle(300);
    uploader.open[0].done();
    await settle();
    run.dispose();
    refresh.mockClear();
    await settle(60_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(pixb.collections).toEqual([]);
    expect(leave()).toBe(false);
  });
});

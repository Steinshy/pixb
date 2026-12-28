import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectImmich, immichVersion } from '@/lib/server/imports/immich';
import { StorageError } from '@/lib/server/storageStatus';
import { fakeImmich, type FakeImmich } from './fakeImmich';

let server: FakeImmich;
let folder: string;
beforeEach(async () => {
  server = await fakeImmich();
  folder = await mkdtemp(path.join(tmpdir(), 'pixb-immich-'));
});
afterEach(async () => {
  vi.useRealTimers();
  await server.close();
  await rm(folder, { recursive: true, force: true });
});
const connect = (signal?: AbortSignal) => connectImmich(server.address, 'my-key', signal);

describe('checking an address', () => {
  it('asks for the version only, without any key', async () => {
    expect(await immichVersion(server.address)).toBe('4.0.1');
    expect(server.requests).toMatchObject([{ url: '/api/server/version', key: undefined }]);
  });
  it('tells a version PixB cannot use from a server that is not Immich', async () => {
    server.version = { major: 1, minor: 0, patch: 0 };
    await expect(immichVersion(server.address)).rejects.toMatchObject({
      code: 'unsupportedVersion',
    });
    server.intercept = (_url, response) => {
      response.statusCode = 401;
      response.end();
    };
    await expect(immichVersion(server.address)).rejects.toMatchObject({ code: 'unreachable' });
  });
});

describe('connecting to Immich', () => {
  it('sends the key with every call and tells who it belongs to', async () => {
    const immich = await connect();
    expect(immich).toMatchObject({ userId: 'me', version: '4.0.1', bytesUsed: 1234 });
    expect(server.requests.map(({ key, type }) => [key, type])).toEqual(
      Array(3).fill(['my-key', 'application/json']),
    );
    server.bytesUsed = null;
    expect((await connect()).bytesUsed).toBeNull();
  });
  it('names the first permission the key lacks, and accepts a key that may do everything', async () => {
    for (const name of ['asset.read', 'asset.download', 'album.read', 'user.read']) {
      server.permissions = ['asset.read', 'asset.download', 'album.read', 'user.read'].filter(
        (other) => other !== name,
      );
      await expect(connect()).rejects.toMatchObject({
        code: 'permissionMissing',
        permission: name,
      });
    }
    server.permissions = undefined;
    await expect(connect()).rejects.toMatchObject({ code: 'permissionMissing' });
    server.permissions = ['all'];
    await expect(connect()).resolves.toBeDefined();
  });
  it.each([1, 5, undefined])('refuses version %s before showing it the rest', async (major) => {
    server.version = { major: major as number, minor: 0, patch: 0 };
    await expect(connect()).rejects.toMatchObject({ code: 'unsupportedVersion' });
    expect(server.requests).toHaveLength(1);
  });
  it('never sends a key that is no key', async () => {
    for (const key of ['', 'two words', 'line\nbreak', 'é', 'a'.repeat(501)])
      await expect(connectImmich(server.address, key)).rejects.toMatchObject({
        code: 'keyRefused',
      });
    expect(server.requests).toHaveLength(0);
  });
  it.each([
    [401, 'keyRefused'],
    [403, 'permissionMissing'],
    [404, 'notFound'],
    [429, 'unreachable'],
    [500, 'unreachable'],
    [302, 'unreachable'],
  ])('turns a %s into %s, without anything Immich wrote', async (status, code) => {
    server.intercept = (_url, response) =>
      response.writeHead(status, { location: 'http://127.0.0.1:1/' }).end('private text');
    const error = await connect().catch((cause) => cause);
    expect(error).toMatchObject({ code });
    expect(`${error.stack}${JSON.stringify(error)}`).not.toMatch(/private text|my-key/);
    expect(server.requests).toHaveLength(1);
  });
  it('treats an answer that is no JSON, far too long or never comes as unreachable', async () => {
    server.intercept = (_url, response) => response.end('<html>');
    await expect(connect()).rejects.toMatchObject({ code: 'unreachable' });
    server.intercept = (_url, response) => response.writeHead(204).end();
    await expect(connect()).rejects.toMatchObject({ code: 'unreachable' });
    server.intercept = (_url, response) => response.end(' '.repeat(21 * 1024 * 1024));
    await expect(connect()).rejects.toMatchObject({ code: 'unreachable' });
    await expect(connectImmich('http://127.0.0.1:1', 'my-key')).rejects.toMatchObject({
      code: 'unreachable',
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const asked = new Promise((resolve) => (server.intercept = resolve));
    const waiting = expect(connect()).rejects.toMatchObject({ code: 'unreachable' });
    await asked;
    await vi.advanceTimersByTimeAsync(30_000);
    await waiting;
  });
  it('stops at once when the import does', async () => {
    const stop = new AbortController();
    server.intercept = () => stop.abort();
    await expect(connect(stop.signal)).rejects.toThrow(
      expect.objectContaining({ name: 'AbortError' }),
    );
  });
});

describe('listing', () => {
  it('reads every page once, and stops when the pages stop moving on', async () => {
    server.pageSize = 2;
    server.assets = ['a', 'b', 'c'].map((id) => ({ id, content: id }));
    const immich = await connect();
    const read = async (from?: number) => {
      const pages = [];
      for await (const { assets, next } of immich.pages({ visibility: 'timeline' }, from))
        pages.push([assets.map(({ id }) => id).join(''), next]);
      return pages;
    };
    expect(await read()).toEqual([
      ['ab', 2],
      ['c', 0],
    ]);
    expect(await read(2)).toEqual([['c', 0]]);
    expect(await read(9)).toEqual([['', 0]]);
    expect(server.searches()[0]).toEqual({
      visibility: 'timeline',
      page: 1,
      size: 1000,
      order: 'asc',
      withExif: false,
    });
    const page = (nextPage: string) =>
      JSON.stringify({ assets: { items: [{ id: 'a' }], nextPage } });
    let calls = 0;
    server.intercept = (_url, response) => response.end(page(String(++calls + 1)));
    expect(await read()).toEqual([
      ['a', 2],
      ['', 0],
    ]);
    server.intercept = (_url, response) => response.end(page('1'));
    expect(await read()).toEqual([['a', 0]]);
    server.intercept = (_url, response) => response.end('{"assets":{}}');
    await expect(read()).rejects.toMatchObject({ code: 'unreachable' });
  });
  it('lists every file, and only asks for sizes when they matter', async () => {
    server.assets = [
      { id: 'a', content: 'abc' },
      { id: 'unread', content: 'abc', exifInfo: null },
    ];
    const immich = await connect();
    const read = async (sizes: boolean) => {
      for await (const { assets } of immich.pages({ visibility: 'timeline', sizes }))
        return assets.map(({ id, size }) => [id, size]);
    };
    expect(await read(false)).toEqual([
      ['a', 0],
      ['unread', 0],
    ]);
    expect(await read(true)).toEqual([['a', 3]]);
  });
  it('describes a file, whatever Immich leaves out', async () => {
    server.assets = [
      { id: 'a', content: 'abc', isFavorite: true, livePhotoVideoId: 'clip' },
      { id: 'b', isTrashed: true, exifInfo: null, originalFileName: '', fileCreatedAt: 'never' },
      { id: 'c', isOffline: true, exifInfo: { fileSizeInByte: -1.5 } },
    ];
    const immich = await connect();
    expect(await immich.asset('a')).toEqual({
      id: 'a',
      ownerId: 'me',
      name: 'a.jpg',
      mime: 'image/jpeg',
      size: 3,
      takenAt: new Date('2020-05-01T10:00:00Z'),
      favorite: true,
      clipId: 'clip',
    });
    expect(await immich.asset('b')).toMatchObject({
      name: 'b',
      size: 0,
      takenAt: null,
    });
    expect(await immich.asset('c')).toMatchObject({ size: 0 });
    await expect(immich.asset('missing')).rejects.toMatchObject({ code: 'notFound' });
  });
  it('asks only for their own albums where others would be listed too', async () => {
    server.albums = [{ id: '1', albumName: 'Summer', assets: [] }];
    expect(await (await connect()).albums()).toEqual([
      { id: '1', name: 'Summer', description: '' },
    ]);
    expect(server.requests.at(-1)!.url).toBe('/api/albums?isOwned=true');
    server.version.major = 2;
    await (await connect()).albums();
    expect(server.requests.at(-1)!.url).toBe('/api/albums');
  });
});

describe('downloading', () => {
  it('saves the original, and gives up past the limit', async () => {
    server.assets = [{ id: 'a', content: 'original' }];
    const immich = await connect();
    const file = path.join(folder, 'a');
    await immich.download('a', file);
    expect(await readFile(file, 'utf8')).toBe('original');
    await expect(immich.download('a', path.join(folder, 'b'), 7)).rejects.toMatchObject({
      code: 'tooLarge',
    });
    await immich.download('a', path.join(folder, 'c'), 8);
    // Told how large it is first, so a disk without that room never gets to fill up.
    const makeRoom = vi.fn().mockRejectedValue(new StorageError('storageFull'));
    await expect(immich.download('a', path.join(folder, 'd'), 8, makeRoom)).rejects.toThrow(
      StorageError,
    );
    expect(makeRoom).toHaveBeenCalledExactlyOnceWith(8);
    expect(await readdir(folder)).toEqual(['a', 'c']);
  });
  it('gives up on a cut or silent download, but not on a slow one', async () => {
    const immich = await connect();
    server.intercept = (_url, response, request) => {
      response.writeHead(200, { 'content-length': 100 }).write('part');
      setImmediate(() => request.socket.destroy());
    };
    await expect(immich.download('a', path.join(folder, 'a'))).rejects.toMatchObject({
      code: 'unreachable',
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let response!: import('node:http').ServerResponse;
    const asked = new Promise<void>((resolve) => {
      server.intercept = (_url, answer) => {
        (response = answer).write('1');
        resolve();
      };
    });
    const file = path.join(folder, 'b');
    const saved = expect(immich.download('a', file)).rejects.toMatchObject({ code: 'unreachable' });
    await asked;
    for (const part of ['2', '3']) {
      await vi.waitFor(async () => expect(await readFile(file, 'utf8')).toHaveLength(+part - 1));
      await vi.advanceTimersByTimeAsync(50_000);
      response.write(part);
    }
    await vi.waitFor(async () => expect(await readFile(file, 'utf8')).toBe('123'));
    await vi.advanceTimersByTimeAsync(60_000);
    await saved;
  });
  it('reports a disk problem of ours as it is', async () => {
    server.assets = [{ id: 'a', content: 'x' }];
    const immich = await connect();
    const full = path.join(folder, 'missing', 'a');
    await expect(immich.download('a', full)).rejects.toMatchObject({ code: 'unreachable' });
    await expect(immich.download('a', '/proc/version/a')).rejects.toMatchObject({
      code: 'ENOTDIR',
    });
    server.intercept = (_url, response) => response.writeHead(204).end();
    await expect(immich.download('a', path.join(folder, 'z'))).rejects.toMatchObject({
      code: 'unreachable',
    });
  });
});

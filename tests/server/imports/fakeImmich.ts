import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeAsset = {
  id: string;
  ownerId?: string;
  visibility?: 'timeline' | 'archive' | 'hidden' | 'locked';
  content?: string;
  size?: number;
  [field: string]: unknown;
};
export type FakeAlbum = { id: string; albumName: string; description?: string; assets: string[] };
type Answer = (response: ServerResponse, request: IncomingMessage) => unknown;

/** A small Immich in this process: made-up files, the real calls. */
export async function fakeImmich() {
  const immich = {
    address: '',
    version: { major: 4, minor: 0, patch: 1 },
    permissions: ['asset.read', 'asset.download', 'album.read', 'user.read'] as unknown,
    bytesUsed: 1234 as number | null,
    pageSize: 1000,
    assets: [] as FakeAsset[],
    albums: [] as FakeAlbum[],
    /** Answers a call instead of the server: return false to let it answer after all. */
    intercept: undefined as undefined | ((url: string, ...rest: Parameters<Answer>) => unknown),
    requests: [] as {
      url: string;
      key?: string;
      type?: string;
      body?: Record<string, unknown>;
    }[],
    downloads: () =>
      immich.requests
        .filter(({ url }) => url.endsWith('/original'))
        .map(({ url }) => url.split('/')[3]),
    searches: () =>
      immich.requests.flatMap(({ url, body }) => (url.endsWith('/metadata') ? [body!] : [])),
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(done);
      }),
  };
  const shown = ({ content = '', size, ...asset }: FakeAsset) => ({
    ownerId: 'me',
    originalFileName: `${asset.id}.jpg`,
    originalMimeType: 'image/jpeg',
    fileCreatedAt: '2020-05-01T10:00:00.000Z',
    isFavorite: false,
    isTrashed: false,
    isOffline: false,
    livePhotoVideoId: null,
    exifInfo: { fileSizeInByte: size ?? content.length },
    ...asset,
  });
  const server = createServer(async (request, response) => {
    const url = request.url!;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    immich.requests.push({
      url,
      body,
      key: request.headers['x-api-key'] as string,
      type: request.headers['content-type'],
    });
    if (immich.intercept && (await immich.intercept(url, response, request)) !== false) return;
    const json = (value: unknown) => response.end(JSON.stringify(value));
    const [, , kind, id, original] = url.split(/[/?]/);
    if (url === '/api/server/version') return json(immich.version);
    if (url === '/api/api-keys/me') return json({ permissions: immich.permissions });
    if (url === '/api/users/me') return json({ id: 'me', quotaUsageInBytes: immich.bytesUsed });
    if (kind === 'albums') return json(immich.albums);
    if (kind === 'search') {
      const album = immich.albums.find((item) => item.id === body.albumIds?.[0]);
      const found = immich.assets.filter(
        (asset) =>
          // As the real one: never the trash, and with details only the files that have some.
          !asset.isTrashed &&
          !asset.isOffline &&
          !(body.withExif && asset.exifInfo === null) &&
          (asset.visibility ?? 'timeline') === body.visibility &&
          (!album || album.assets.includes(asset.id)),
      );
      const from = (body.page - 1) * immich.pageSize;
      const items = found
        .slice(from, from + immich.pageSize)
        .map((asset) => ({ ...shown(asset), ...(!body.withExif && { exifInfo: undefined }) }));
      const nextPage = found.length > from + immich.pageSize ? String(body.page + 1) : null;
      return json({ assets: { items, nextPage } });
    }
    const asset = immich.assets.find((item) => item.id === id);
    if (!asset) return void response.writeHead(400).end('{"message":"private text"}');
    return original ? response.end(asset.content) : json(shown(asset));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  immich.address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return immich;
}
export type FakeImmich = Awaited<ReturnType<typeof fakeImmich>>;

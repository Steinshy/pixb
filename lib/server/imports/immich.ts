import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { normalizeServerUrl } from '@/lib/server/publicUrl';
import { storageFailure } from '@/lib/server/storageStatus';
import { plausibleDate } from '@/lib/utils/plausibleDate';

// Talks to one person's Immich server with their own key. The address comes from the instance
// settings and the paths are fixed here, so the key goes nowhere else: redirects are refused, and
// nothing the other server writes ends up in an error or a log.

const PERMISSIONS = ['asset.read', 'asset.download', 'album.read', 'user.read'];
const SUPPORTED = { from: 2, to: 4 };
const PAGE_SIZE = 1000;
const ANSWER_MS = 30_000;
/** Someone is waiting next to the address they typed. */
const CHECK_MS = 5_000;
const SILENCE_MS = 60_000;
/** A page of 1,000 files is about 2 MB; long descriptions can make it a few times larger. */
const ANSWER_BYTES = 20 * 1024 * 1024;

export type ImmichProblem =
  | 'invalidAddress'
  | 'keyRefused'
  | 'permissionMissing'
  | 'unreachable'
  | 'unsupportedVersion'
  | 'notFound'
  | 'tooLarge';
export class ImmichError extends Error {
  constructor(
    readonly code: ImmichProblem,
    /** The permission the key lacks. */
    readonly permission?: string,
  ) {
    super(`Immich: ${code}`);
    this.name = 'ImmichError';
  }
}

export type Asset = {
  id: string;
  ownerId: string;
  name: string;
  mime: string;
  /** In bytes; 0 when Immich doesn't know, or wasn't asked. */
  size: number;
  takenAt: Date | null;
  favorite: boolean;
  /** The moving part of a Live Photo, a file of its own that no search lists. */
  clipId: string | null;
};
export type Album = { id: string; name: string; description: string };
export type Search = {
  visibility: 'timeline' | 'archive';
  albumId?: string;
  /** Asks for the sizes too. Immich then leaves out the files it hasn't read the details of yet. */
  sizes?: boolean;
};

type Json = Record<string, unknown>;
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const record = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Json;
const list = (value: unknown) => {
  if (!Array.isArray(value)) throw new ImmichError('unreachable');
  return value.map(record);
};

function toAsset(raw: Json): Asset {
  const size = Number(record(raw.exifInfo).fileSizeInByte);
  return {
    id: text(raw.id),
    ownerId: text(raw.ownerId),
    name: text(raw.originalFileName) || text(raw.id),
    mime: text(raw.originalMimeType),
    size: Number.isSafeInteger(size) && size > 0 ? size : 0,
    takenAt: plausibleDate(Date.parse(text(raw.fileCreatedAt))),
    favorite: raw.isFavorite === true,
    clipId: text(raw.livePhotoVideoId) || null,
  };
}

async function readJson(response: Response): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > ANSWER_BYTES) throw new ImmichError('unreachable');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

type Caller = { key?: string; signal?: AbortSignal; answerMs?: number };
function immichCalls(address: string, { key, signal, answerMs = ANSWER_MS }: Caller) {
  /** Everything that isn't a clear refusal counts as "can't be reached", and is worth a retry. */
  async function call<T>(
    path: string,
    read: (response: Response, quiet: () => void) => Promise<T>,
    { body, permission }: { body?: Json; permission?: string } = {},
  ): Promise<T> {
    const silence = new AbortController();
    let timer = setTimeout(() => silence.abort(), answerMs);
    try {
      const response = await fetch(`${address}/api${path}`, {
        method: body ? 'POST' : 'GET',
        // Without this type, Immich 3.1 answered every search with its first page.
        headers: { ...(key && { 'x-api-key': key }), 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
        redirect: 'manual',
        cache: 'no-store',
        signal: signal ? AbortSignal.any([signal, silence.signal]) : silence.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 401) throw new ImmichError('keyRefused');
        if (response.status === 403) throw new ImmichError('permissionMissing', permission);
        // Immich answers 400 for a file that is gone or isn't theirs.
        if ([400, 404].includes(response.status)) throw new ImmichError('notFound');
        throw new ImmichError('unreachable');
      }
      return await read(response, () => {
        clearTimeout(timer);
        timer = setTimeout(() => silence.abort(), SILENCE_MS);
      });
    } catch (error) {
      silence.abort();
      signal?.throwIfAborted();
      // A full disk is ours to report, not Immich's.
      if (error instanceof ImmichError || storageFailure(error)) throw error;
      throw new ImmichError('unreachable');
    } finally {
      clearTimeout(timer);
    }
  }
  const get = async (path: string, permission?: string) =>
    record(await call(path, readJson, { permission }));
  /** Refuses a version PixB can't work with. */
  async function version() {
    const { major, minor, patch } = await get('/server/version');
    if (!(Number(major) >= SUPPORTED.from && Number(major) <= SUPPORTED.to))
      throw new ImmichError('unsupportedVersion');
    return { major: Number(major), name: `${major}.${minor}.${patch}` };
  }
  return { call, get, version };
}

/** The address of an Immich server, from what someone typed. */
export function immichAddress(typed: string): string {
  try {
    return normalizeServerUrl(typed);
  } catch {
    throw new ImmichError('invalidAddress');
  }
}

/** The version of the Immich at this address, which it tells without a key. */
export async function immichVersion(address: string, signal?: AbortSignal): Promise<string> {
  try {
    return (await immichCalls(address, { signal, answerMs: CHECK_MS }).version()).name;
  } catch (error) {
    // No key was shown, so a refusal comes from something else than Immich.
    if (error instanceof ImmichError && error.code !== 'unsupportedVersion')
      throw new ImmichError('unreachable');
    throw error;
  }
}

/** Opens Immich with someone's key, after checking that it can do everything an import needs. */
export async function connectImmich(address: string, key: string, signal?: AbortSignal) {
  if (!/^[\x21-\x7e]{1,500}$/.test(key)) throw new ImmichError('keyRefused');
  const { call, get, version } = immichCalls(address, { key, signal });
  const { major, name } = await version();
  const granted = (await get('/api-keys/me')).permissions;
  const missing = PERMISSIONS.find(
    (needed) => !Array.isArray(granted) || !(granted.includes('all') || granted.includes(needed)),
  );
  if (missing) throw new ImmichError('permissionMissing', missing);
  const me = await get('/users/me', 'user.read');

  async function listPage({ visibility, albumId, sizes }: Search, page: number) {
    const body = {
      visibility,
      page,
      size: PAGE_SIZE,
      order: 'asc',
      withExif: !!sizes,
      ...(albumId && { albumIds: [albumId] }),
    };
    const answer = record(
      await call('/search/metadata', readJson, { body, permission: 'asset.read' }),
    );
    const { items, nextPage } = record(answer.assets);
    return { items: list(items).map(toAsset), next: Number(nextPage) || 0 };
  }

  return {
    userId: text(me.id),
    version: name,
    /** What this person's files take up over there, when Immich knows. */
    bytesUsed: typeof me.quotaUsageInBytes === 'number' ? me.quotaUsageInBytes : null,

    /** Their own albums: from version 3 on, others' shared albums are listed too unless asked. */
    async albums(): Promise<Album[]> {
      const path = major >= 3 ? '/albums?isOwned=true' : '/albums';
      return list(await call(path, readJson, { permission: 'album.read' })).map((album) => ({
        id: text(album.id),
        name: text(album.albumName),
        description: text(album.description),
      }));
    },

    /** Page by page, each file once. Stops when the pages stop moving on (seen in Immich 3.1). */
    async *pages(search: Search, from = 1): AsyncGenerator<{ assets: Asset[]; next: number }> {
      const seen = new Set<string>();
      for (let page = from; page;) {
        const { items, next } = await listPage(search, page);
        const assets = items.filter(({ id }) => id && !seen.has(id));
        for (const { id } of assets) seen.add(id);
        const following = assets.length && next > page ? next : 0;
        yield { assets, next: following };
        page = following;
      }
    },

    /** Resolves while the server answers at all, whatever happened to one file. */
    ping: () => get('/server/version'),

    asset: async (id: string) =>
      toAsset(await get(`/assets/${encodeURIComponent(id)}`, 'asset.read')),

    /**
     * Saves the original in a new file; gives up on a larger one than `limit` bytes. `makeRoom`
     * hears how large it is before it comes, or 0 when Immich doesn't say.
     */
    async download(
      id: string,
      path: string,
      limit = Infinity,
      makeRoom?: (bytes: number) => Promise<void>,
    ): Promise<void> {
      await call(
        `/assets/${encodeURIComponent(id)}/original`,
        async (response, quiet) => {
          if (!response.body) throw new ImmichError('unreachable');
          const announced = Number(response.headers.get('content-length')) || 0;
          if (announced > limit) throw new ImmichError('tooLarge');
          await makeRoom?.(announced);
          let size = 0;
          quiet();
          await pipeline(
            Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
            new Transform({
              transform(chunk: Buffer, _encoding, done) {
                quiet();
                size += chunk.length;
                done(size > limit ? new ImmichError('tooLarge') : null, chunk);
              },
            }),
            createWriteStream(path, { flags: 'wx', mode: 0o600 }),
          );
        },
        { permission: 'asset.download' },
      );
    },
  };
}
export type Immich = Awaited<ReturnType<typeof connectImmich>>;

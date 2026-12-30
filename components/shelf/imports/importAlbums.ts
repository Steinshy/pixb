import type { ImportAlbum } from '@/lib/import/types';
import { requestBatches } from '@/lib/utils/batches';
import type { CollectionPage, LibraryCollection } from '@/types/library';
import { shelfApi, ShelfApiError } from '../api';

/** Runs one request, and again after whatever paused the import. */
type Attempt = <T>(step: () => Promise<T>) => Promise<T>;

const COLLECTIONS = '/api/v1/collections';
const isError = (cause: unknown, code: string) =>
  cause instanceof ShelfApiError && cause.code === code;
const send = <T>(url: string, method: string, body: object) =>
  shelfApi<T>(url, { method, body: JSON.stringify(body) });

/** Puts imported files in collections named after their albums. */
export function createImportAlbums(albums: ImportAlbum[]) {
  const descriptions = new Map(albums.map(({ name, description }) => [name, description]));
  const waiting = new Map<string, Set<string>>();
  const collections = new Map<string, string>();
  /** Deleted while the import ran: not made again. */
  const gone = new Set<string>();

  /** An earlier import made this collection, or it is made now that a file needs it. */
  async function findOrMake(name: string): Promise<{ id: string; made: boolean }> {
    for (let page = 1, hasMore = true; hasMore; page++) {
      const query = new URLSearchParams({ q: name, order: 'oldest', page: String(page) });
      const result = await shelfApi<CollectionPage>(`${COLLECTIONS}?${query}`);
      const found = result.collections.find((collection) => collection.name === name);
      if (found) return { id: found.id, made: false };
      hasMore = result.hasMore;
    }
    const { collection } = await send<{ collection: LibraryCollection }>(COLLECTIONS, 'POST', {
      name,
    });
    return { id: collection.id, made: true };
  }
  async function collectionFor(name: string, attempt: Attempt): Promise<string> {
    const known = collections.get(name);
    if (known) return known;
    // Looked for again on every try: the answer to making it can get lost.
    const { id, made } = await attempt(() => findOrMake(name));
    collections.set(name, id);
    const description = descriptions.get(name);
    if (made && description)
      await attempt(() => send(`${COLLECTIONS}/${id}`, 'PATCH', { description }));
    return id;
  }

  /** One file deleted meanwhile refuses its whole batch: halves find it, and the others join. */
  async function join(collection: string, ids: string[], attempt: Attempt): Promise<void> {
    try {
      await attempt(() => send(`${COLLECTIONS}/${collection}/members`, 'POST', { ids }));
    } catch (cause) {
      if (!isError(cause, 'notFound')) throw cause;
      if (ids.length === 1) return;
      const half = Math.ceil(ids.length / 2);
      await join(collection, ids.slice(0, half), attempt);
      await join(collection, ids.slice(half), attempt);
    }
  }

  return {
    add: (names: string[], id: string) => {
      for (const name of names) {
        if (gone.has(name)) continue;
        const ids = waiting.get(name) ?? new Set();
        waiting.set(name, ids.add(id));
      }
    },
    /** Returns the albums that couldn't be filled; their files keep waiting for the next time. */
    fill: async (attempt: Attempt): Promise<string[]> => {
      const failed: string[] = [];
      for (const [name, ids] of waiting) {
        try {
          for (const batch of requestBatches([...ids])) {
            await join(await collectionFor(name, attempt), batch, attempt);
            for (const id of batch) ids.delete(id);
          }
          if (!ids.size) waiting.delete(name);
        } catch (cause) {
          if (isError(cause, 'collectionNotFound')) {
            gone.add(name);
            waiting.delete(name);
          } else failed.push(name);
        }
      }
      return failed;
    },
  };
}
export type ImportAlbums = ReturnType<typeof createImportAlbums>;

import { FILE_IDS_PER_REQUEST } from '@/lib/config/library';
import type { ImportAlbum, ImportItem } from '@/lib/import/types';
import { fileHash } from '@/lib/utils/fileHash';
import { findMatches } from '../uploads/useDuplicates';
import { createImportAlbums, type ImportAlbums } from './importAlbums';
import { createImportPauses, problemCode, type ImportPauses } from './importPauses';
import { createImportUploader, type ImportUploader } from './importUploader';
import { spaced } from './spaced';
import { allSettled, type ImportProgress } from './types';

/** Files opened at once: five being sent, and the next one ready. */
const OPEN_FILES = 6;
/** Unpacked files take room on this device, so larger ones go alone. */
const OPEN_BYTES = 1024 ** 3;
/** Comparing contents takes a while: smaller batches keep the numbers moving. */
const CHECK_BYTES = 512 * 1024 ** 2;
const PROBLEMS_KEPT = 100;
const PUBLISH_MS = 200;
const REFRESH_MS = 15_000;
const ALBUMS_MS = 10_000;

const IDLE: ImportProgress = {
  state: 'idle',
  pause: null,
  total: 0,
  added: 0,
  existing: 0,
  failed: 0,
  bytesDone: 0,
  bytesTotal: 0,
  problems: [],
  followed: false,
};

function* checkBatches(items: ImportItem[]): Generator<ImportItem[]> {
  let batch: ImportItem[] = [];
  let bytes = 0;
  for (const item of items) {
    if (
      batch.length === FILE_IDS_PER_REQUEST ||
      (batch.length && bytes + item.size > CHECK_BYTES)
    ) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(item);
    bytes += item.size;
  }
  if (batch.length) yield batch;
}

/**
 * Adds the files of an export to the library, a few at a time, whatever page is open. Files already
 * there are skipped, so starting again carries on. Lives outside React: hours of progress would
 * otherwise render the whole library again and again.
 */
export function createImportRun(refreshLibrary: () => void) {
  const listeners = new Set<() => void>();
  let progress = IDLE;
  let shown = IDLE;
  let user = '';
  let onSettled: (() => void) | undefined;
  let albums: ImportAlbums;
  let pauses: ImportPauses;
  let uploader: ImportUploader | undefined;
  let failedItems: ImportItem[] = [];
  /** Added, but PixB couldn't say as which file, so their albums still miss them. */
  let unplaced: ImportItem[] = [];
  let stopped = false;
  let disposed = false;
  let followed = false;
  const holds = { busy: 0, scrolled: 0 };
  let refreshHeld = false;
  let filling: Promise<string[]> = Promise.resolve([]);
  const sent = new Map<ImportItem, number>();

  const publish = spaced(PUBLISH_MS, () => {
    let bytesDone = progress.bytesDone;
    for (const bytes of sent.values()) bytesDone += bytes;
    shown = { ...progress, bytesDone, followed };
    for (const listener of listeners) listener();
  });
  const active = () => progress.state === 'running' || progress.state === 'paused';
  const refresh = spaced(REFRESH_MS, () => {
    // Someone far down the list gets the new files once, at the end: each refresh loads all of it.
    refreshHeld = holds.busy > 0 || (holds.scrolled > 0 && active());
    if (!refreshHeld) refreshLibrary();
  });
  const fillAlbums = spaced(ALBUMS_MS, () => void fill(pauses.attempt));
  const update = (change: Partial<ImportProgress>) => {
    progress = { ...progress, ...change };
    publish.ask();
  };
  /** One at a time: two could each make the same collection. */
  const fill = (how: ImportPauses['attempt']) => (filling = filling.then(() => albums.fill(how)));

  const finished = (item: ImportItem, id: string | null) => {
    if (id) albums.add(item.albums, id);
    else if (item.albums.length) unplaced.push(item);
    update({ bytesDone: progress.bytesDone + item.size });
    fillAlbums.ask();
  };
  const fail = (item: ImportItem, cause: unknown) => {
    if (stopped) return;
    failedItems.push(item);
    update({ failed: progress.failed + 1, bytesDone: progress.bytesDone + item.size });
    if (progress.problems.length >= PROBLEMS_KEPT) return;
    const reason = item.size ? problemCode(cause) : 'fileEmpty';
    update({ problems: [...progress.problems, { name: item.name, reason }] });
  };

  /** The ID each file already has in the library: same size first, then the same contents. */
  async function known(items: ImportItem[]): Promise<Map<ImportItem, string>> {
    const sizes = await pauses.attempt(() => findMatches(items.map(({ size }) => ({ size }))));
    const hashed: { item: ImportItem; size: number; hash: string }[] = [];
    for (const item of items.filter((_, index) => sizes[index])) {
      if (stopped) break;
      // One that can't be read says so when its turn to be sent comes.
      const data = await item.open().catch(() => null);
      const hash = data && (await fileHash(data, () => stopped).catch(() => null));
      if (hash) hashed.push({ item, size: item.size, hash });
    }
    const matches = await pauses.attempt(() =>
      findMatches(hashed.map(({ size, hash }) => ({ size, hash }))),
    );
    return new Map(
      hashed.flatMap(({ item }, index) => {
        const match = matches[index];
        return match ? [[item, match.id] as const] : [];
      }),
    );
  }
  /** Looks once more for the files their albums still miss. */
  async function place() {
    const items = unplaced;
    unplaced = [];
    for (const batch of checkBatches(items)) {
      const found = await known(batch).catch(() => null);
      for (const item of batch) {
        const id = found?.get(item);
        if (id) albums.add(item.albums, id);
        else unplaced.push(item);
      }
    }
  }
  async function* missing(items: ImportItem[]): AsyncGenerator<ImportItem> {
    for (const batch of checkBatches(items)) {
      let existing: Map<ImportItem, string>;
      try {
        existing = await known(batch);
      } catch (cause) {
        // Without an answer they could be there twice.
        for (const item of batch) fail(item, cause);
        continue;
      }
      for (const item of batch) {
        const id = existing.get(item);
        if (!id) yield item;
        else {
          update({ existing: progress.existing + 1 });
          finished(item, id);
        }
      }
    }
  }
  async function add(item: ImportItem) {
    try {
      const id = await pauses.attempt(async () => {
        const data = await item.open();
        // A piece of a ZIP that is gone only fails once read, and then looks like a lost connection.
        await data.slice(0, 1).arrayBuffer();
        return uploader!.send(item, data, (bytes) => {
          sent.set(item, bytes);
          publish.ask();
        });
      });
      update({ added: progress.added + 1 });
      sent.delete(item);
      finished(item, id ?? (await known([item]).catch(() => null))?.get(item) ?? null);
      refresh.ask();
    } catch (cause) {
      sent.delete(item);
      fail(item, cause);
    }
  }
  async function addAll(items: ImportItem[]) {
    const open = new Map<Promise<void>, number>();
    let bytes = 0;
    for await (const item of missing(items)) {
      while (open.size >= OPEN_FILES || (open.size && bytes + item.size > OPEN_BYTES))
        await Promise.race(open.keys());
      if (stopped) break;
      bytes += item.size;
      const task = add(item).finally(() => {
        open.delete(task);
        bytes -= item.size;
      });
      open.set(task, item.size);
    }
    await Promise.all(open.keys());
  }

  const leaving = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };
  async function run(items: ImportItem[]) {
    stopped = disposed = false;
    failedItems = [];
    pauses = createImportPauses(user, (pause) => {
      update({ state: pause ? 'paused' : 'running', pause });
      publish.now();
    });
    window.addEventListener('beforeunload', leaving);
    publish.now();
    try {
      uploader = await pauses.attempt(() => createImportUploader(user, OPEN_FILES - 1));
      // PixB refuses an empty file, and the whole question about it and its neighbours.
      for (const item of items) if (!item.size) fail(item, null);
      await addAll(items.filter(({ size }) => size));
    } catch (cause) {
      for (const item of items) fail(item, cause);
    } finally {
      fillAlbums.cancel();
      if (!disposed) await place();
      // Stopped: what was added still joins its albums, if PixB answers.
      const left = disposed ? [] : await fill(stopped ? (step) => step() : pauses.attempt);
      const incomplete = new Set([...left, ...unplaced.flatMap((item) => item.albums)]);
      // First, so that many files with a problem never hide them.
      const unfilled = [...incomplete].slice(0, PROBLEMS_KEPT);
      update({
        problems: [
          ...unfilled.map((name) => ({ name, reason: 'collectionAddFailed' as const })),
          ...progress.problems,
        ],
      });
      uploader?.close();
      uploader = undefined;
      pauses.stop();
      window.removeEventListener('beforeunload', leaving);
      update({ state: 'done', pause: null });
      if (allSettled(progress)) onSettled?.();
      if (!disposed) {
        publish.now();
        refresh.now();
      }
    }
  }
  const stop = () => {
    if (!active()) return;
    stopped = true;
    pauses.stop();
    uploader?.close();
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    progress: () => shown,
    /**
     * Keeps the library as it is while someone selects files or looks at one: enough new files
     * would push those off the loaded pages. It catches up once released. `scrolled` is for someone
     * who loaded more than the first page, and only lasts until the import ends.
     */
    holdRefresh: (reason: keyof typeof holds = 'busy') => {
      holds[reason]++;
      return () => {
        holds[reason]--;
        if (refreshHeld) refresh.now();
      };
    },
    /** For the page of the import, as long as it is open. */
    follow: () => {
      followed = true;
      publish.now();
      return () => {
        followed = false;
        publish.now();
      };
    },
    /** `settled` runs once every file had its turn, which an import that was stopped never reaches. */
    start: (userId: string, items: ImportItem[], plan: ImportAlbum[], settled?: () => void) => {
      if (active()) return;
      user = userId;
      onSettled = settled;
      albums = createImportAlbums(plan);
      unplaced = [];
      progress = {
        ...IDLE,
        state: 'running',
        total: items.length,
        bytesTotal: items.reduce((total, { size }) => total + size, 0),
      };
      void run(items);
    },
    /** After a pause that doesn't end by itself. */
    resume: () => pauses?.resume(),
    stop,
    retryFailed: () => {
      if (progress.state !== 'done' || !progress.problems.length) return;
      const items = failedItems;
      const bytes = items.reduce((total, { size }) => total + size, 0);
      update({
        state: 'running',
        failed: 0,
        problems: [],
        bytesDone: progress.bytesDone - bytes,
      });
      void run(items);
    },
    /** Forgets a finished import. */
    clear: () => {
      if (progress.state !== 'done') return;
      progress = IDLE;
      failedItems = unplaced = [];
      publish.now();
    },
    dispose: () => {
      disposed = true;
      stop();
      publish.cancel();
      refresh.cancel();
      fillAlbums.cancel();
    },
  };
}
export type ImportRun = ReturnType<typeof createImportRun>;

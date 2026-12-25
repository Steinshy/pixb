import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Import, User } from '@prisma/client';
import { COLLECTION_DESCRIPTION_MAX_LENGTH } from '@/lib/config/library';
import { prisma } from '@/lib/db/prisma';
import { collectionName } from '@/lib/import/collectionName';
import { ImmichError, type Album, type Asset, type Immich } from '@/lib/server/imports/immich';
import { ImportStopped, type Progress } from '@/lib/server/imports/progress';
import { getInstanceSettings } from '@/lib/server/instance';
import { collectionMembership, LibraryError } from '@/lib/server/library';
import { logger } from '@/lib/server/logger';
import { readContentHash } from '@/lib/server/medias/contentHash';
import { createMediaFromPath } from '@/lib/server/medias/create';
import { BYTES_IN_GB_NUM } from '@/lib/server/medias/quota';
import { getTusStorageDir } from '@/lib/server/storagePaths';
import { assertStorageCapacity, storageFailure } from '@/lib/server/storageStatus';
import { requestBatches } from '@/lib/utils/batches';
import { cutText } from '@/lib/utils/cutText';
import { guessMimeType } from '@/lib/utils/mimeTypes';
import type { ImportProblem } from '@/types/import';

const PASSES = 3;
const VISIBILITIES = ['timeline', 'archive'] as const;
const RETRY_FILE_MS = 2_000;

/** A photo, or the moving part of a Live Photo: each is a file of its own, known by its own key. */
type Item = { key: string; id: string; photo: Asset; clip: boolean };
const itemsOf = (assets: Asset[]): Item[] =>
  assets.flatMap((photo) =>
    [photo.id, photo.clipId].flatMap((id, index) =>
      id ? [{ key: `immich:${id}`, id, photo, clip: index === 1 }] : [],
    ),
  );

/**
 * Brings one person's files and albums over. Everything already here is recognized by its
 * `source_keys`, so it can stop anywhere and start again.
 */
export async function runImport(
  job: Import,
  immich: Immich,
  progress: Progress,
  { signal, save }: { signal: AbortSignal; save: () => Promise<void> },
): Promise<void> {
  const user_id = job.user_id;
  const { at, counts } = progress;
  const directory = await getTusStorageDir();
  await mkdir(directory, { recursive: true });
  const { maxUploadSize } = await getInstanceSettings();
  const limit = maxUploadSize > 0 ? maxUploadSize * 1024 * 1024 : Infinity;

  // Read each time: people keep using their library, and an administrator can change its size.
  const owner = () => prisma.user.findUniqueOrThrow({ where: { id: user_id } });
  async function lacking(bytes: number): Promise<number> {
    const { quota, cached_quota_used: used } = await owner();
    return quota ? Math.max(0, Number(used) + bytes - quota * BYTES_IN_GB_NUM) : 0;
  }

  const mine = (assets: Asset[]) => assets.filter(({ ownerId }) => ownerId === immich.userId);

  // A file deleted here while the import runs stays deleted.
  async function known(items: Item[]) {
    const keys = items.map(({ key }) => key);
    const medias = await prisma.media.findMany({
      where: {
        user_id,
        source_keys: { hasSome: keys },
        OR: [{ deleted_at: null }, { deleted_at: { gte: job.created_at } }],
      },
      select: { id: true, source_keys: true, created_at: true, deleted_at: true },
      take: keys.length,
    });
    return new Map(
      medias.flatMap((media) => media.source_keys.map((key) => [key, media] as const)),
    );
  }

  async function count(): Promise<void> {
    counts.total = at.bytes = 0;
    for (const visibility of VISIBILITIES)
      for await (const { assets } of immich.pages({ visibility, sizes: true })) {
        const items = itemsOf(mine(assets));
        counts.total += items.length;
        // A file here with the very same size is most likely the same one, so it needs no room.
        const here = await known(items);
        const sizes = await prisma.media.groupBy({
          by: ['size'],
          where: {
            user_id,
            deleted_at: null,
            size: { in: items.map(({ photo }) => BigInt(photo.size)) },
          },
        });
        const same = new Set(sizes.map(({ size }) => Number(size)));
        for (const { key, clip, photo } of items)
          if (!clip && !here.has(key) && !same.has(photo.size)) at.bytes += photo.size;
      }
    at.missing = await lacking(at.bytes);
    if (at.missing) throw new ImportStopped('quotaExceeded');
    await assertStorageCapacity(directory, at.bytes);
  }

  /** Adds one file, or tells why it can't be. */
  async function add(
    { id, key, photo, clip }: Item,
    user: User,
  ): Promise<ImportProblem['reason'] | null> {
    const file = clip ? await immich.asset(id) : photo;
    const source = path.join(directory, `import-${randomUUID()}`);
    try {
      await immich.download(id, source, limit, (bytes) => assertStorageCapacity(directory, bytes));
      const { size } = await stat(source);
      const contentHash = await readContentHash(source);
      signal.throwIfAborted();
      const same =
        contentHash &&
        (await prisma.media.findFirst({
          where: {
            user_id,
            deleted_at: null,
            size: BigInt(size),
            content_hash: contentHash,
          },
          orderBy: { id: 'asc' },
          select: { id: true },
        }));
      if (same) {
        // The date and favorite someone chose here win.
        await prisma.media.updateMany({
          where: { id: same.id },
          data: { source_keys: { push: key } },
        });
        progress.advance();
        progress.count('existing');
        return null;
      }
      // Immich has types of its own, such as `image/svg`: only for a name PixB can't tell one from.
      const type = guessMimeType(file.name) ?? file.mime;
      const result = await createMediaFromPath(user, source, file.name, type, {
        serviceDate: photo.takenAt,
        isFavorite: photo.favorite,
        sourceKey: key,
        contentHash,
      });
      if ('data' in result) {
        progress.advance();
        progress.count('added');
        if (!clip) at.bytes -= Math.min(at.bytes, size);
        return null;
      }
      if (result.error.message !== 'Quota exceeded')
        return result.error.status === 413 ? 'tooLarge' : 'refused';
      at.missing = await lacking(Math.max(size, at.bytes));
      throw new ImportStopped('quotaExceeded');
    } finally {
      await rm(source, { force: true });
    }
  }

  /**
   * One file Immich can't give, or PixB can't save, is skipped, as long as Immich, the storage and
   * the database themselves still work.
   */
  async function tryAdd(item: Item, user: User): Promise<ImportProblem['reason'] | null> {
    for (let again = true; ; again = false)
      try {
        return await add(item, user);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof ImportStopped || storageFailure(error)) throw error;
        const theirs = error instanceof ImmichError;
        if (theirs && error.code === 'tooLarge') return 'tooLarge';
        if (theirs && error.code === 'notFound') return 'unavailable';
        if (theirs && error.code !== 'unreachable') throw error;
        if (!again) {
          await (theirs ? immich.ping() : owner());
          if (theirs) return 'unavailable';
          logger.warn({ importId: job.id.toString(), error }, 'Import could not save a file');
          return 'refused';
        }
        await sleep(RETRY_FILE_MS, undefined, { signal });
      }
  }

  async function addPage(assets: Asset[]): Promise<void> {
    const items = itemsOf(mine(assets));
    const [here, user] = await Promise.all([known(items), owner()]);
    for (const item of items) {
      signal.throwIfAborted();
      const media = here.get(item.key);
      if (media) {
        // Added by this import just before a restart, or here all along.
        const since = at.pass === 1 ? +job.created_at : at.saved;
        const first = media.source_keys[0] === item.key;
        if (first && +media.created_at > since) progress.count('added');
        else if (at.pass === 1) progress.count('existing');
        continue;
      }
      const reason = await tryAdd(item, user);
      if (reason) progress.fail({ name: item.photo.name, reason });
    }
  }

  async function addFiles(): Promise<void> {
    for (;;) {
      for (const visibility of VISIBILITIES.slice(VISIBILITIES.indexOf(at.visibility))) {
        if (visibility !== at.visibility) Object.assign(at, { visibility, page: 1 });
        for await (const { assets, next } of immich.pages({ visibility }, at.page)) {
          await addPage(assets);
          if (!next) break;
          at.page = next;
          await save();
        }
      }
      at.unsettled = at.pass === PASSES && at.grew > 0;
      if (at.grew === 0 || at.pass === PASSES) return;
      progress.nextPass();
      await save();
    }
  }

  async function fillAlbum(album: Album): Promise<void> {
    const name = collectionName(album.name);
    if (!name) return;
    let collection: bigint | undefined;
    let complete = true;
    for (const visibility of VISIBILITIES)
      for await (const { assets } of immich.pages({ visibility, albumId: album.id })) {
        const items = itemsOf(mine(assets));
        const here = await known(items);
        const ids = new Set<bigint>();
        for (const { key } of items) {
          const media = here.get(key);
          if (!media) complete = false;
          else if (!media.deleted_at) ids.add(media.id);
        }
        for (const batch of requestBatches([...ids])) {
          signal.throwIfAborted();
          collection ??= await collectionFor(name, album.description);
          await collectionMembership(user_id, collection, batch.map(String), true);
        }
      }
    if (!complete) progress.incomplete(name);
  }
  /** An album joins the collection that already has its name. */
  async function collectionFor(name: string, about: string): Promise<bigint> {
    const same = await prisma.collection.findFirst({
      where: { user_id, name },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (same) return same.id;
    const description = cutText(about.trim(), COLLECTION_DESCRIPTION_MAX_LENGTH).trim() || null;
    return (await prisma.collection.create({ data: { user_id, name, description } })).id;
  }

  if (at.phase === 'counting') {
    await count();
    at.phase = 'files';
    await save();
  }
  if (at.phase === 'files') {
    await addFiles();
    at.phase = 'albums';
    await save();
  }
  for (const album of await immich.albums()) {
    signal.throwIfAborted();
    try {
      await fillAlbum(album);
    } catch (error) {
      // Its collection, or one of its files, was deleted at that very moment.
      if (!(error instanceof LibraryError)) throw error;
      progress.incomplete(collectionName(album.name));
    }
  }
}

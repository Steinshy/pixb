import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { heifWithExif } from './heif';

const state = vi.hoisted(() => ({ probe: vi.fn(), db: {} as Record<string, unknown> }));
vi.mock('@/lib/server/medias/storage', () => ({ runFfprobe: state.probe }));
vi.mock('@/lib/db/prisma', () => ({ prisma: state.db }));
vi.mock('@/lib/server/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));

import { fillLivePhotos, pairLivePhoto, readLiveId } from '@/lib/server/medias/livePhotos';

// Made up, like every file here.
const ID = '00000000-AAAA-4BBB-8CCC-000000000001';

/** An EXIF block with a maker note, laid out as iPhones do. */
function exifWithNote(id: string, { maker = 'Apple iOS\0', type = 2, order = 'MM' } = {}) {
  const u16 = (n: number) => Buffer.from([n >> 8, n & 255]);
  const u32 = (n: number) => Buffer.concat([u16(n >>> 16), u16(n & 65535)]);
  const entry = (tag: number, kind: number, count: number, value: number) =>
    Buffer.concat([u16(tag), u16(kind), u32(count), u32(value)]);
  const text = Buffer.from(`${id}\0`, 'latin1');
  // Header (14 bytes), one entry (2 + 12), the next list's offset (4), then the text.
  const note = Buffer.concat([
    Buffer.from(maker.padEnd(12, '\0').slice(0, 12), 'latin1'),
    Buffer.from(order, 'latin1'),
    u16(1),
    entry(0x11, type, text.length, 32),
    u32(0),
    text,
  ]);
  return Buffer.concat([
    Buffer.from('MM\0*', 'latin1'),
    u32(8),
    u16(1),
    entry(0x8769, 4, 1, 26),
    u32(0),
    u16(1),
    entry(0x927c, 7, note.length, 44),
    u32(0),
    note,
  ]);
}

let dir: string;
let bare: Buffer;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-live-'));
  bare = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#000' } })
    .jpeg()
    .toBuffer();
});
afterAll(() => rm(dir, { recursive: true, force: true }));
beforeEach(() => vi.clearAllMocks());

async function file(name: string, data: Buffer) {
  const at = path.join(dir, name);
  await writeFile(at, data);
  return at;
}
function jpeg(exif: Buffer) {
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exif]);
  const length = body.length + 2;
  return Buffer.concat([
    bare.subarray(0, 2),
    Buffer.from([0xff, 0xe1, length >> 8, length & 255]),
    body,
    bare.subarray(2),
  ]);
}

describe('the ID of a Live Photo', () => {
  it('is read from a HEIC and from a JPEG', async () => {
    const heic = await file('a.heic', heifWithExif(exifWithNote(ID)));
    expect(await readLiveId(heic, 'image/heic')).toBe(ID);
    expect(await readLiveId(await file('a.jpg', jpeg(exifWithNote(ID))), 'image/jpeg')).toBe(ID);
  });
  it('is read from the clip', async () => {
    const tags = { 'com.apple.quicktime.content.identifier': ID };
    state.probe.mockResolvedValue(JSON.stringify({ format: { tags } }));
    expect(await readLiveId('/clip.mov', 'video/quicktime')).toBe(ID);
    expect(await readLiveId('/clip.mp4', 'video/mp4')).toBe(ID);
  });
  it.each([
    ['another maker', exifWithNote(ID, { maker: 'Other\0' })],
    ['an ID that is no text', exifWithNote(ID, { type: 4 })],
    ['a byte order that does not hold', exifWithNote(ID, { order: 'II' })],
    ['text that is no ID', exifWithNote('not an <id>')],
    ['a note cut short', exifWithNote(ID).subarray(0, 70)],
    ['no maker note', exifWithNote(ID).subarray(0, 26)],
  ])('is empty for %s', async (_, exif) => {
    expect(await readLiveId(await file('b.heic', heifWithExif(exif)), 'image/heic')).toBe('');
  });
  it('is empty for other files, plain ones and damaged ones', async () => {
    expect(await readLiveId(await file('c.jpg', bare), 'image/jpeg')).toBe('');
    expect(await readLiveId(await file('d.jpg', Buffer.from('no')), 'image/jpeg')).toBe('');
    expect(await readLiveId('/x.webm', 'video/webm')).toBe('');
    state.probe.mockResolvedValue(null);
    expect(await readLiveId('/x.mov', 'video/quicktime')).toBe('');
  });
});

type Row = {
  id: bigint;
  mime_type: string;
  is_favorite: boolean;
  user_id: bigint;
  collections: { collection_id: bigint; position: number | null; collection: { share: unknown } }[];
};
const row = (id: bigint, mime_type: string, over: Partial<Row> = {}): Row => ({
  id,
  mime_type,
  user_id: 10n,
  is_favorite: false,
  collections: [],
  ...over,
});
const inCollection = (collection_id: bigint, shared = false, position: number | null = null) => ({
  collection_id,
  position,
  collection: { share: shared ? { id: 1n } : null },
});
const photo = (over?: Partial<Row>) => row(1n, 'image/heic', over);
const clip = (over?: Partial<Row>) => row(2n, 'video/quicktime', over);
function fakeTx(rows: Row[]) {
  return {
    $executeRaw: vi.fn(),
    media: {
      findMany: vi.fn(async () => rows),
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    collection: { updateMany: vi.fn() },
    collectionMedia: { createMany: vi.fn(), deleteMany: vi.fn() },
  };
}
const pair = async (rows: Row[], id = ID) => {
  const tx = fakeTx(rows);
  await pairLivePhoto(tx as never, 10n, id);
  return tx;
};
const linked = { where: { id: 2n }, data: { live_photo_id: 1n } };

describe('pairing', () => {
  it.each([
    ['photo first', [photo(), clip()]],
    ['clip first', [clip(), photo()]],
  ])('links the clip to its photo, %s', async (_, rows) => {
    const tx = await pair(rows);
    expect(tx.media.update.mock.calls).toEqual([[linked]]);
    // Only this person's files that are free, there and without a link of their own.
    expect(tx.media.findMany.mock.calls[0]).toEqual([
      expect.objectContaining({
        where: {
          user_id: 10n,
          live_id: ID,
          deleted_at: null,
          is_shared: false,
          live_photo_id: null,
          live_clip: { is: null },
        },
      }),
    ]);
  });
  it('leaves a half alone, and files without an ID', async () => {
    expect((await pair([photo()])).media.update).not.toHaveBeenCalled();
    expect((await pair([clip()])).media.update).not.toHaveBeenCalled();
    expect((await pair([photo(), clip()], '')).media.findMany).not.toHaveBeenCalled();
  });
  it('gives each photo one clip', async () => {
    const tx = await pair([photo(), clip(), row(3n, 'video/quicktime')]);
    expect(tx.media.update.mock.calls).toEqual([[linked]]);
  });
  it('moves the clip’s favorite, collections and cover to the photo', async () => {
    const collections = [inCollection(5n, false, 4)];
    const tx = await pair([photo(), clip({ is_favorite: true, collections })]);
    expect(tx.collectionMedia.createMany).toHaveBeenCalledWith({
      data: [{ collection_id: 5n, position: 4, media_id: 1n, user_id: 10n }],
      skipDuplicates: true,
    });
    expect(tx.collection.updateMany).toHaveBeenCalledWith({
      where: { user_id: 10n, cover_media_id: 2n },
      data: { cover_media_id: 1n },
    });
    expect(tx.collectionMedia.deleteMany).toHaveBeenCalledWith({ where: { media_id: 2n } });
    expect(tx.media.update.mock.calls).toEqual([
      [{ where: { id: 1n }, data: { is_favorite: true } }],
      [linked],
    ]);
  });
  it.each([
    ['photo', [photo({ collections: [inCollection(5n, true)] }), clip()]],
    ['clip', [photo(), clip({ collections: [inCollection(5n, true)] })]],
  ])('never shows more through a shared collection that has only the %s', async (_, rows) => {
    expect((await pair(rows)).media.update).not.toHaveBeenCalled();
  });
  it('pairs two halves added to the same shared collection', async () => {
    const collections = [inCollection(5n, true)];
    const tx = await pair([photo({ collections }), clip({ collections })]);
    expect(tx.media.update.mock.calls).toEqual([[linked]]);
  });
});

describe('files uploaded before', () => {
  const run = { stopping: () => false, assertLock: () => {} };
  it('are read once and paired; files out of reach wait for the next run', async () => {
    const tx = fakeTx([photo(), clip()]);
    const stored = [
      { id: 1n, user_id: 10n, mime_type: 'image/heic', file_data: path.join(dir, 'gone.heic') },
      {
        id: 2n,
        user_id: 10n,
        mime_type: 'image/heic',
        file_data: await file('old.heic', heifWithExif(exifWithNote(ID))),
      },
      { id: 3n, user_id: 10n, mime_type: 'image/jpeg', file_data: await file('old.jpg', bare) },
    ];
    const findMany = vi.fn(async ({ where }) => stored.filter((item) => item.id > where.id.gt));
    Object.assign(state.db, {
      media: { findMany },
      $transaction: async (work: (client: unknown) => unknown) => work(tx),
    });
    expect(await fillLivePhotos(run)).toBe(true);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ live_id: null });
    expect(tx.media.updateMany.mock.calls).toEqual([
      [{ where: { id: 2n }, data: { live_id: ID } }],
      [{ where: { id: 3n }, data: { live_id: '' } }],
    ]);
    expect(tx.media.update.mock.calls).toEqual([[linked]]);
  });
  it('are skipped when deleted meanwhile', async () => {
    const tx = fakeTx([photo(), clip()]);
    tx.media.updateMany.mockResolvedValue({ count: 0 });
    Object.assign(state.db, { $transaction: async (work: (c: unknown) => unknown) => work(tx) });
    await fillLivePhotos(run);
    expect(tx.media.update).not.toHaveBeenCalled();
  });
});

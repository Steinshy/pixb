import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  settings: vi.fn(),
  stat: vi.fn(),
  store: vi.fn(),
  remove: vi.fn(),
  queue: vi.fn(),
  finalize: vi.fn(),
  findCollection: vi.fn(),
  create: vi.fn(),
  captureDate: vi.fn(),
  mediaSize: vi.fn(),
  needsCopy: vi.fn(),
  liveId: vi.fn(),
  pair: vi.fn(),
  reread: vi.fn(),
}));
vi.mock('node:fs/promises', () => ({ stat: state.stat }));
vi.mock('@/lib/server/instance', () => ({ getInstanceSettings: state.settings }));
vi.mock('@/lib/server/storageStatus', () => ({
  assertStorageMove: vi.fn(),
}));
vi.mock('@/lib/server/medias/storage', () => ({
  storeMediaFileFromPath: state.store,
  deleteMediaFiles: state.remove,
  MagicByteError: class extends Error {},
}));
vi.mock('@/lib/server/medias/quota', () => ({ finalizeWithUserQuota: state.finalize }));
vi.mock('@/lib/server/medias/uid', () => ({ generateUniqueMediaUid: async () => 'new-uid' }));
vi.mock('@/lib/server/medias/jobs', () => ({ wakeMediaJobs: state.queue }));
vi.mock('@/lib/server/medias/captureDate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/medias/captureDate')>()),
  readCaptureDate: state.captureDate,
}));
vi.mock('@/lib/server/medias/dimensions', () => ({ readMediaSize: state.mediaSize }));
vi.mock('@/lib/server/medias/playback', () => ({ needsPlaybackCopy: state.needsCopy }));
vi.mock('@/lib/server/medias/livePhotos', () => ({
  readLiveId: state.liveId,
  pairLivePhoto: state.pair,
}));
import { createMediaFromPath } from '@/lib/server/medias/create';
import { MagicByteError } from '@/lib/server/medias/storage';
const owner = { id: 1n, quota: 1, cached_quota_used: 0n };
beforeEach(() => {
  vi.clearAllMocks();
  state.remove.mockResolvedValue(undefined);
  state.settings.mockResolvedValue({ maxUploadSize: 5, allowedFileTypes: '' });
  state.stat.mockResolvedValue({ size: 100 });
  const stored = {
    path: '/safe/stored.png',
    filename: 'test.png',
    mimeType: 'image/png',
    size: 100,
  };
  state.store.mockResolvedValue(stored);
  state.findCollection.mockResolvedValue({ id: 3n });
  state.captureDate.mockResolvedValue(null);
  state.mediaSize.mockResolvedValue(null);
  state.needsCopy.mockResolvedValue(false);
  state.liveId.mockResolvedValue('');
  state.create.mockImplementation(async ({ data }) => ({ id: 2n, ...data }));
  state.finalize.mockImplementation(async (_owner, _size, create) => ({
    ok: true,
    data: await create({
      collection: { findFirst: state.findCollection },
      media: { create: state.create, findUniqueOrThrow: state.reread },
    }),
  }));
});
describe('validated upload finalization', () => {
  it('places a photo on the timeline by when it was taken, read from the stored file', async () => {
    const taken = new Date('2024-07-04T16:22:10Z');
    state.captureDate.mockResolvedValue(taken);
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    expect(state.captureDate).toHaveBeenCalledWith('/safe/stored.png', 'image/png');
    const { data } = state.create.mock.calls[0][0];
    expect(data.captured_at).toEqual(taken);
    expect(data.created_at).toBeInstanceOf(Date);
    expect(data.created_at.getTime()).toBeGreaterThan(taken.getTime());
  });
  it('pairs a Live Photo as it is saved, and answers with the photo for its clip', async () => {
    const save = () => createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    await save();
    expect(state.create.mock.calls[0][0].data.live_id).toBe('');
    expect(state.pair).not.toHaveBeenCalled();
    state.liveId.mockResolvedValue('made-up-id');
    state.reread.mockResolvedValueOnce({ id: 2n, live_photo: null });
    expect(await save()).toEqual({ data: { id: 2n } });
    expect(state.create.mock.calls[1][0].data.live_id).toBe('made-up-id');
    expect(state.pair).toHaveBeenCalledWith(expect.anything(), 1n, 'made-up-id');
    state.reread.mockResolvedValueOnce({ id: 2n, live_photo: { id: 1n } });
    expect(await save()).toEqual({ data: { id: 1n } });
  });
  it('keeps the date and favorite an imported file had in its photo service', async () => {
    const serviceDate = new Date('2019-05-01T10:00:00Z');
    const create = () =>
      createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png', {
        serviceDate,
        isFavorite: true,
      });
    await create();
    const sameDay = new Date('2019-05-01T12:00:00Z');
    state.captureDate.mockResolvedValue(sameDay);
    await create();
    state.captureDate.mockResolvedValue(new Date('2024-07-04T16:22:10Z'));
    await create();
    const stored = state.create.mock.calls.map(([{ data }]) => [
      data.captured_at,
      data.is_favorite,
    ]);
    expect(stored).toEqual([
      [serviceDate, true],
      [sameDay, true],
      [serviceDate, true],
    ]);
  });
  it('places a file by when it last changed only when nothing says when it was taken', async () => {
    const changedDate = new Date('2020-06-02T10:00:00Z');
    const taken = new Date('2018-07-04T16:22:10Z');
    const create = () =>
      createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png', { changedDate });
    await create();
    state.captureDate.mockResolvedValue(taken);
    await create();
    expect(state.create.mock.calls.map(([{ data }]) => data.captured_at)).toEqual([
      changedDate,
      taken,
    ]);
  });
  it('remembers which file of another library it is, with the hash the import has read', async () => {
    const contentHash = 'a'.repeat(64);
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png', {
      sourceKey: 'immich:1',
      contentHash,
    });
    expect(state.create.mock.calls[0][0].data).toMatchObject({
      source_keys: ['immich:1'],
      content_hash: contentHash,
    });
  });
  it('places a file without any date by its upload time, and not as a favorite', async () => {
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    const { data } = state.create.mock.calls[0][0];
    expect(data.captured_at).toEqual(data.created_at);
    expect(data.is_favorite).toBe(false);
  });
  it('stores the size a photo is shown at in the same insert, read from the stored file', async () => {
    state.mediaSize.mockResolvedValue({ width: 3024, height: 4032 });
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    expect(state.mediaSize).toHaveBeenCalledWith('/safe/stored.png', 'image/png');
    expect(state.create.mock.calls[0][0].data).toMatchObject({ width: 3024, height: 4032 });
  });
  it('stores no size when the file has none to read', async () => {
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    const { data } = state.create.mock.calls[0][0];
    expect(data.width).toBeUndefined();
    expect(data.height).toBeUndefined();
  });
  it('places a file without a capture date at its exact upload time', async () => {
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    const { data } = state.create.mock.calls[0][0];
    expect(data.captured_at).toBe(data.created_at);
  });

  it('creates private media independent of legacy user preferences', async () => {
    const result = await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    expect(result).toHaveProperty('data.is_shared', false);
    expect(state.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          user_id: 1n,
          uid: 'new-uid',
          is_shared: false,
          file_data: '/safe/stored.png',
        }),
      }),
    );
  });
  it('uses actual staged file size for quota enforcement', async () => {
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png', { knownSize: 1 });
    expect(state.finalize).toHaveBeenCalledWith(owner, 100, expect.any(Function));
  });
  it('adds a verified collection inside the quota transaction', async () => {
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png', { collectionId: 3n });
    expect(state.findCollection).toHaveBeenCalledWith({ where: { id: 3n, user_id: 1n } });
    expect(state.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          collections: { create: { collection_id: 3n } },
        }),
      }),
    );
  });
  it('cleans stored files if a collection disappears before finalization', async () => {
    state.findCollection.mockResolvedValue(null);
    const result = await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png', {
      collectionId: 3n,
    });
    expect(result).toMatchObject({ error: { status: 404 } });
    expect(state.create).not.toHaveBeenCalled();
    expect(state.remove).toHaveBeenCalledWith('/safe/stored.png');
  });
  it('rejects unknown file paths before storage', async () => {
    state.stat.mockResolvedValue(null);
    expect(await createMediaFromPath(owner, '/missing', 'test.png', 'image/png')).toMatchObject({
      error: { status: 404 },
    });
    expect(state.store).not.toHaveBeenCalled();
  });
  it('rejects zero or invalid file sizes', async () => {
    state.stat.mockResolvedValue({ size: 0 });
    expect(await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png')).toMatchObject({
      error: { status: 422 },
    });
  });
  it('rejects files larger than the instance maximum', async () => {
    state.stat.mockResolvedValue({ size: 6 * 1024 * 1024 });
    expect(await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png')).toMatchObject({
      error: { status: 413 },
    });
    expect(state.store).not.toHaveBeenCalled();
  });
  it('does not enforce retired MIME restrictions during finalization', async () => {
    state.settings.mockResolvedValue({ maxUploadSize: 0, allowedFileTypes: 'image/jpeg' });
    expect(await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png')).toMatchObject({
      data: { id: 2n },
    });
    expect(state.store).toHaveBeenCalled();
  });
  it('still rejects content that fails storage MIME validation', async () => {
    state.store.mockRejectedValueOnce(new MagicByteError('File type does not match content'));
    expect(await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png')).toMatchObject({
      error: { status: 422, message: 'File type does not match content' },
    });
    expect(state.create).not.toHaveBeenCalled();
  });
  it('cleans stored data on quota failure', async () => {
    state.finalize.mockResolvedValue({ ok: false, message: 'Quota exceeded', status: 400 });
    expect(await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png')).toMatchObject({
      error: { status: 400, message: 'Quota exceeded' },
    });
    expect(state.remove).toHaveBeenCalledWith('/safe/stored.png');
  });
  it('cleans stored data on database failure', async () => {
    state.finalize.mockRejectedValue(new Error('Database unavailable'));
    await expect(
      createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png'),
    ).rejects.toThrow();
    expect(state.remove).toHaveBeenCalledWith('/safe/stored.png');
  });
  it('stores the preview job in the same insert as the file, then wakes the workers', async () => {
    const result = await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    expect(result).toHaveProperty('data.id', 2n);
    expect(state.create.mock.calls[0][0].data.jobs).toEqual({ create: [{ kind: 'preview' }] });
    expect(state.queue).toHaveBeenCalledOnce();
    expect(state.queue.mock.invocationCallOrder[0]).toBeGreaterThan(
      state.create.mock.invocationCallOrder[0],
    );
  });
  it.each([
    ['archive.zip', 'application/zip'],
    // Never shown as a picture, so never handed to the SVG renderer either.
    ['drawing.svg', 'image/svg+xml'],
  ])('queues no preview work for %s, which shows an icon', async (filename, mimeType) => {
    state.store.mockResolvedValue({ path: '/safe/x', filename, mimeType, size: 100 });
    await createMediaFromPath(owner, '/tmp/upload', filename, mimeType);
    expect(state.create.mock.calls[0][0].data.jobs).toEqual({ create: [] });
  });
  it.each([
    ['IMG_0001.HEIC', 'application/octet-stream', 'image/heic'],
    ['clip.mov', '', 'video/quicktime'],
    ['DSC_0663.NEF', 'application/octet-stream', 'application/octet-stream'],
    ['clip.mov', 'video/mp4', 'video/mp4'],
  ])('stores %s sent as "%s" as %s, whichever way it was uploaded', async (name, sent, stored) => {
    await createMediaFromPath(owner, '/tmp/upload', name, sent);
    expect(state.store).toHaveBeenCalledWith('/tmp/upload', name, stored, owner.id);
  });
  it('has a text file read for search, and nothing drawn', async () => {
    state.store.mockResolvedValue({
      path: '/safe/notes.txt',
      filename: 'notes.txt',
      mimeType: 'text/plain',
      size: 100,
    });
    await createMediaFromPath(owner, '/tmp/upload', 'notes.txt', 'text/plain');
    expect(state.create.mock.calls[0][0].data.jobs).toEqual({ create: [{ kind: 'text' }] });
  });
  it('queues the first page of a PDF and its words', async () => {
    state.store.mockResolvedValue({
      path: '/safe/notes.pdf',
      filename: 'notes.pdf',
      mimeType: 'application/pdf',
      size: 100,
    });
    await createMediaFromPath(owner, '/tmp/upload', 'notes.pdf', 'application/pdf');
    expect(state.create.mock.calls[0][0].data.jobs).toEqual({
      create: [{ kind: 'preview' }, { kind: 'text' }],
    });
  });
  it('queues only the poster for a video browsers already play, so it never waits for a copy', async () => {
    state.store.mockResolvedValue({
      path: '/safe/clip.mp4',
      filename: 'clip.mp4',
      mimeType: 'video/mp4',
      size: 100,
    });
    await createMediaFromPath(owner, '/tmp/upload', 'clip.mp4', 'video/mp4');
    expect(state.needsCopy).toHaveBeenCalledWith('/safe/clip.mp4', 'video/mp4');
    expect(state.create.mock.calls[0][0].data.jobs).toEqual({ create: [{ kind: 'preview' }] });
  });
  it('queues the poster and the playable copy a video needs, in the same insert', async () => {
    state.needsCopy.mockResolvedValue(true);
    state.store.mockResolvedValue({
      path: '/safe/IMG_0001.mov',
      filename: 'IMG_0001.MOV',
      mimeType: 'video/quicktime',
      size: 100,
    });
    await createMediaFromPath(owner, '/tmp/upload', 'IMG_0001.MOV', 'video/quicktime');
    expect(state.create.mock.calls[0][0].data.jobs).toEqual({
      create: [{ kind: 'preview' }, { kind: 'playback' }],
    });
    expect(state.queue).toHaveBeenCalledOnce();
  });
  it('queues nothing when the quota rejects the upload', async () => {
    state.finalize.mockResolvedValue({ ok: false, message: 'Storage quota exceeded', status: 413 });
    await createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png');
    expect(state.queue).not.toHaveBeenCalled();
  });
  it('reports the database failure even when cleanup also fails', async () => {
    state.finalize.mockRejectedValue(new Error('Database unavailable'));
    state.remove.mockRejectedValue(new Error('cleanup failed'));
    await expect(
      createMediaFromPath(owner, '/tmp/upload', 'test.png', 'image/png'),
    ).rejects.toThrow('Database unavailable');
  });
  it('treats an unreadable staged upload as missing', async () => {
    state.stat.mockRejectedValue(Object.assign(new Error('gone'), { code: 'ENOENT' }));
    expect(await createMediaFromPath(owner, '/tmp/missing', 'a.png', 'image/png')).toEqual({
      error: { message: 'Upload not found', status: 404 },
    });
    expect(state.store).not.toHaveBeenCalled();
  });
});

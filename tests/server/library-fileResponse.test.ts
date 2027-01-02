import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const db = vi.hoisted(() => ({ media: { findFirst: vi.fn() }, mediaJob: { findUnique: vi.fn() } }));
const access = vi.hoisted(() => vi.fn());
const storage = vi.hoisted(() => ({ root: '', thumb: vi.fn(), cover: vi.fn(), preview: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
vi.mock('@/lib/server/medias/accessKey', () => ({ authorizeMediaRequestAccess: access }));
vi.mock('@/lib/server/storagePaths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/storagePaths')>()),
  getMediaStorageDir: async () => storage.root,
}));
vi.mock('@/lib/server/medias/storage', () => ({
  ensureMediaThumbnail: storage.thumb,
  ensureMediaCover: storage.cover,
  ensureMediaPreview: storage.preview,
}));
import { serveFile } from '@/lib/server/fileProxy';
let filePath: string;
beforeAll(async () => {
  storage.root = await mkdtemp(path.join(os.tmpdir(), 'pixb-file-test-'));
  filePath = path.join(storage.root, 'file.bin');
  await writeFile(filePath, '0123456789');
});
afterAll(async () => {
  if (!path.basename(storage.root).startsWith('pixb-file-test-')) throw Error('Unsafe cleanup');
  await rm(storage.root, { recursive: true, force: true });
});
beforeEach(() => {
  vi.clearAllMocks();
  db.media.findFirst.mockResolvedValue({
    id: 1n,
    uid: 'file-uid',
    filename: 'test.jpg',
    mime_type: 'image/jpeg',
    file_data: filePath,
    user_id: 1n,
    is_shared: false,
  });
  access.mockResolvedValue({ ok: true, owns: true });
  storage.thumb.mockResolvedValue(filePath);
  storage.cover.mockResolvedValue(filePath);
  storage.preview.mockResolvedValue(filePath);
});
describe('deleted files', () => {
  beforeEach(async () => {
    const media = await db.media.findFirst();
    db.media.findFirst.mockResolvedValue({ ...media, is_shared: true, deleted_at: new Date() });
  });
  it('still show to their owner, who may want them back', async () => {
    const response = await serveFile({ virtualPath: 'file-uid', variant: 'thumb' });
    expect(response.status).toBe(200);
    await response.arrayBuffer();
  });
  it('never open through their own link or a collection link', async () => {
    access.mockResolvedValue({ ok: true, owns: false });
    expect((await serveFile({ virtualPath: 'file-uid', variant: 'original' })).status).toBe(404);
    const authorize = async () => true;
    expect(
      (await serveFile({ virtualPath: 'file-uid', variant: 'original', authorize })).status,
    ).toBe(404);
  });
});
describe('authorized file responses', () => {
  it.each([false, true])(
    'serves extension-bearing originals with download=%s',
    async (download) => {
      const response = await serveFile({
        virtualPath: 'file-uid.jpg',
        variant: 'original',
        download,
      });
      expect(db.media.findFirst).toHaveBeenCalledWith({
        where: { uid: 'file-uid' },
        include: { live_clip: true },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')).toContain(
        download ? 'attachment' : 'inline',
      );
      expect(await response.text()).toBe('0123456789');
    },
  );
  it('keeps the stored MIME type even if a URL suffix is changed', async () => {
    const response = await serveFile({ virtualPath: 'file-uid.mp4', variant: 'original' });
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    await response.text();
  });
  it('denies extension-bearing private and revoked links', async () => {
    access.mockResolvedValue({ ok: false, status: 404 });
    expect((await serveFile({ virtualPath: 'file-uid.jpg', variant: 'original' })).status).toBe(
      404,
    );
    db.media.findFirst.mockResolvedValue(null);
    expect((await serveFile({ virtualPath: 'old-uid.jpg', variant: 'original' })).status).toBe(404);
  });
  it.each(['original', 'thumb', 'cover', 'preview'] as const)(
    'denies private %s assets before reading storage',
    async (variant) => {
      access.mockResolvedValue({ ok: false, status: 404 });
      const r = await serveFile({ virtualPath: 'file-uid', variant });
      expect(r.status).toBe(404);
      expect(storage.thumb).not.toHaveBeenCalled();
      expect(storage.cover).not.toHaveBeenCalled();
      expect(storage.preview).not.toHaveBeenCalled();
    },
  );
  it('returns the complete image without public caching', async () => {
    const r = await serveFile({ virtualPath: 'file-uid', variant: 'original' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('0123456789');
    expect(r.headers.get('content-disposition')).toContain('inline');
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it.each(['text/html', 'image/svg+xml', 'text/javascript', 'application/zip'])(
    'forces %s to download',
    async (mime) => {
      db.media.findFirst.mockResolvedValue({
        mime_type: mime,
        filename: 'unsafe.html',
        file_data: filePath,
      });
      const r = await serveFile({ virtualPath: 'file-uid', variant: 'original' });
      expect(r.headers.get('content-disposition')).toContain('attachment');
      await r.text();
    },
  );
  it("serves a video's poster", async () => {
    storage.thumb.mockResolvedValue(null);
    const r = await serveFile({ virtualPath: 'file-uid', variant: 'cover' });
    expect(r.headers.get('content-type')).toBe('image/webp');
    expect(await r.text()).toBe('0123456789');
  });
  it('refuses an address that names no file', async () => {
    expect((await serveFile({ virtualPath: '../secret', variant: 'original' })).status).toBe(404);
    expect(db.media.findFirst).not.toHaveBeenCalled();
  });
  it('returns not found when the stored file is gone', async () => {
    db.media.findFirst.mockResolvedValue({
      mime_type: 'image/jpeg',
      filename: 'gone.jpg',
      file_data: path.join(storage.root, 'gone.jpg'),
    });
    expect((await serveFile({ virtualPath: 'file-uid', variant: 'original' })).status).toBe(404);
  });
  it('serves a PDF inline only through its authorized preview route', async () => {
    db.media.findFirst.mockResolvedValue({
      mime_type: 'application/pdf',
      filename: 'paper.pdf',
      file_data: filePath,
    });
    const original = await serveFile({ virtualPath: 'file-uid', variant: 'original' });
    expect(original.headers.get('content-disposition')).toContain('attachment');
    await original.text();
    const preview = await serveFile({ virtualPath: 'file-uid', variant: 'preview' });
    expect(preview.headers.get('content-disposition')).toContain('inline');
    expect(preview.headers.get('content-type')).toBe('application/pdf');
    await preview.text();
  });
  it.each(['text/plain', 'text/html', 'application/json', 'application/xml'])(
    'serves %s as plain text in its preview, so it can be read but never runs',
    async (mime) => {
      db.media.findFirst.mockResolvedValue({ mime_type: mime, filename: 'x', file_data: filePath });
      const preview = await serveFile({
        virtualPath: 'file-uid',
        variant: 'preview',
        requestHeaders: new Headers({ range: 'bytes=0-3' }),
      });
      expect(preview.status).toBe(206);
      expect(preview.headers.get('content-type')).toBe('text/plain');
      expect(preview.headers.get('x-content-type-options')).toBe('nosniff');
      expect(preview.headers.get('content-range')).toBe('bytes 0-3/10');
      expect(await preview.text()).toBe('0123');
      expect(storage.preview).not.toHaveBeenCalled();
      const original = await serveFile({ virtualPath: 'file-uid', variant: 'original' });
      expect(original.headers.get('content-type')).toBe(mime);
      expect(original.headers.get('content-disposition')).toContain('attachment');
      await original.text();
    },
  );
  it.each(['application/zip', 'image/jpeg'])(
    'has no preview for %s, which needs none or has none',
    async (mime) => {
      db.media.findFirst.mockResolvedValue({ mime_type: mime, filename: 'x', file_data: filePath });
      expect((await serveFile({ virtualPath: 'file-uid', variant: 'preview' })).status).toBe(404);
      expect(storage.preview).not.toHaveBeenCalled();
    },
  );
  describe('video previews', () => {
    const video = () =>
      db.media.findFirst.mockResolvedValue({
        id: 1n,
        mime_type: 'video/quicktime',
        filename: 'IMG_0001.MOV',
        file_data: filePath,
      });
    const copyPath = () => path.join(storage.root, 'playback', 'file.mp4');
    afterEach(() => rm(copyPath(), { force: true }));

    it('plays the original and says the copy is coming while one is being made', async () => {
      video();
      db.mediaJob.findUnique.mockResolvedValue({ progress: 42, failed_at: null });
      const r = await serveFile({ virtualPath: 'file-uid', variant: 'preview' });
      expect(db.mediaJob.findUnique).toHaveBeenCalledWith({
        where: { media_id_kind: { media_id: 1n, kind: 'playback' } },
        select: { progress: true, failed_at: true },
      });
      expect(r.headers.get('x-pixb-playback')).toBe('pending');
      expect(r.headers.get('x-pixb-playback-progress')).toBe('42');
      expect(r.headers.get('content-type')).toBe('video/quicktime');
      expect(await r.text()).toBe('0123456789');
    });

    it.each([
      ['no copy is needed', null],
      ['the copy failed for good', { progress: null, failed_at: new Date() }],
    ])('plays the original when %s', async (_case, job) => {
      video();
      db.mediaJob.findUnique.mockResolvedValue(job);
      const r = await serveFile({ virtualPath: 'file-uid', variant: 'preview' });
      expect(r.headers.get('x-pixb-playback')).toBe('original');
      expect(r.headers.get('x-pixb-playback-progress')).toBeNull();
      expect(await r.text()).toBe('0123456789');
    });

    it('serves the playable copy once made, byte ranges included, never the original', async () => {
      video();
      await mkdir(path.dirname(copyPath()), { recursive: true });
      await writeFile(copyPath(), 'mp4-copy-bytes');
      const r = await serveFile({
        virtualPath: 'file-uid',
        variant: 'preview',
        requestHeaders: new Headers({ range: 'bytes=4-7' }),
      });
      expect(db.mediaJob.findUnique).not.toHaveBeenCalled();
      expect(r.status).toBe(206);
      expect(r.headers.get('x-pixb-playback')).toBe('ready');
      expect(r.headers.get('content-type')).toBe('video/mp4');
      expect(r.headers.get('content-range')).toBe('bytes 4-7/14');
      expect(await r.text()).toBe('copy');
      const original = await serveFile({ virtualPath: 'file-uid', variant: 'original' });
      expect(original.headers.get('x-pixb-playback')).toBeNull();
      expect(await original.text()).toBe('0123456789');
    });
  });
  it('serves a HEIC original as its generated WebP preview, inline', async () => {
    db.media.findFirst.mockResolvedValue({
      mime_type: 'image/heic',
      filename: 'IMG_0001.HEIC',
      file_data: filePath,
    });
    const r = await serveFile({ virtualPath: 'file-uid', variant: 'preview' });
    expect(storage.preview).toHaveBeenCalledWith(filePath, 'image/heic');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/webp');
    expect(r.headers.get('content-disposition')).toContain('inline');
    await r.text();
  });
  it('returns not found when a HEIC preview cannot be made, leaving the original alone', async () => {
    db.media.findFirst.mockResolvedValue({
      mime_type: 'image/heif',
      filename: 'x',
      file_data: filePath,
    });
    storage.preview.mockRejectedValue(new Error('ffmpeg exited with code 1'));
    expect((await serveFile({ virtualPath: 'file-uid', variant: 'preview' })).status).toBe(404);
    const original = await serveFile({ virtualPath: 'file-uid', variant: 'original' });
    expect(await original.text()).toBe('0123456789');
  });
  it('forces download even for visual originals when requested', async () => {
    const r = await serveFile({ virtualPath: 'file-uid', variant: 'original', download: true });
    expect(r.headers.get('content-disposition')).toContain('attachment');
    await r.text();
  });
  it('supports playback byte ranges', async () => {
    const r = await serveFile({
      virtualPath: 'file-uid',
      variant: 'original',
      request: new Request('http://local', { headers: { range: 'bytes=2-5' } }),
    });
    expect(r.status).toBe(206);
    expect(r.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await r.text()).toBe('2345');
  });
  it('supports suffix ranges', async () => {
    const r = await serveFile({
      virtualPath: 'file-uid',
      variant: 'original',
      request: new Request('http://local', { headers: { range: 'bytes=-3' } }),
    });
    expect(await r.text()).toBe('789');
  });
  it.each(['bytes=99-', 'bytes=5-2', 'bytes=', 'bytes=0-1,4-5'])(
    'rejects invalid range %s',
    async (range) => {
      expect(
        (
          await serveFile({
            virtualPath: 'file-uid',
            variant: 'original',
            request: new Request('http://local', { headers: { range } }),
          })
        ).status,
      ).toBe(416);
    },
  );
  it('returns headers without opening a body for HEAD', async () => {
    const r = await serveFile({
      virtualPath: 'file-uid',
      variant: 'original',
      request: new Request('http://local', { method: 'HEAD' }),
    });
    expect(r.body).toBeNull();
    expect(r.headers.get('content-length')).toBe('10');
  });
  it('rejects storage traversal on the host platform', async () => {
    db.media.findFirst.mockResolvedValue({
      mime_type: 'image/jpeg',
      file_data: path.join(storage.root, '..', 'outside.jpg'),
    });
    await expect(serveFile({ virtualPath: 'file-uid', variant: 'original' })).rejects.toThrow(
      'Invalid file path',
    );
  });
  it('returns not found for removed UIDs and missing derivatives', async () => {
    db.media.findFirst.mockResolvedValueOnce(null);
    expect((await serveFile({ virtualPath: 'old-uid', variant: 'original' })).status).toBe(404);
    storage.thumb.mockResolvedValue(null);
    expect((await serveFile({ virtualPath: 'file-uid', variant: 'thumb' })).status).toBe(404);
  });
});

describe('Live Photos', () => {
  const photo = {
    id: 1n,
    uid: 'file-uid',
    filename: 'Renamed.heic',
    mime_type: 'image/heic',
    timeline_at: new Date('2026-01-01'),
  };
  let clip: { id: bigint; filename: string; mime_type: string; file_data: string };
  beforeEach(async () => {
    const file_data = path.join(storage.root, 'clip.mov');
    await writeFile(file_data, 'moving part');
    clip = { id: 2n, filename: 'IMG_0001.MOV', mime_type: 'video/quicktime', file_data };
    db.media.findFirst.mockResolvedValue({ ...photo, file_data: filePath, live_clip: clip });
    db.mediaJob.findUnique.mockResolvedValue(null);
  });
  const serve = (variant: 'live' | 'original', download = false) =>
    serveFile({ virtualPath: 'file-uid', variant, download });

  it('show their clip under the photo’s own address', async () => {
    const response = await serve('live');
    expect(response.headers.get('content-type')).toBe('video/quicktime');
    expect(response.headers.get('content-disposition')).toContain('inline');
    expect(await response.text()).toBe('moving part');
  });
  it('say while the clip is being prepared', async () => {
    db.mediaJob.findUnique.mockResolvedValue({ progress: 40, failed_at: null });
    const response = await serve('live');
    expect(response.headers.get('x-pixb-playback')).toBe('pending');
    // The work is the clip's, not the photo's.
    expect(db.mediaJob.findUnique.mock.calls[0][0].where).toEqual({
      media_id_kind: { media_id: 2n, kind: 'playback' },
    });
    await response.arrayBuffer();
  });
  it('keep the clip closed to anyone who may not see the photo', async () => {
    access.mockResolvedValue({ ok: false });
    expect((await serve('live')).status).toBe(404);
    expect((await serve('original', true)).status).toBe(404);
  });
  it('have no clip address without a clip', async () => {
    db.media.findFirst.mockResolvedValue({ ...photo, file_data: filePath, live_clip: null });
    expect((await serve('live')).status).toBe(404);
  });
  it('download as both originals, or the photo alone when the clip is gone', async () => {
    const both = await serve('original', true);
    expect(both.headers.get('content-type')).toBe('application/zip');
    expect(both.headers.get('content-disposition')).toContain('Renamed.zip');
    const body = Buffer.from(await both.arrayBuffer()).toString('latin1');
    for (const part of ['Renamed.heic', 'Renamed.MOV', 'moving part']) expect(body).toContain(part);
    await rm(clip.file_data);
    const alone = await serve('original', true);
    expect(alone.headers.get('content-type')).toBe('image/heic');
    await alone.arrayBuffer();
  });
});

describe('how the browser may show a file', () => {
  const strict = "default-src 'none'; frame-ancestors 'self'; sandbox";
  const picture = `${strict}; style-src 'unsafe-inline'`;
  const media =
    "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";

  async function serve(
    mime: string,
    variant: 'original' | 'preview' = 'original',
    download = false,
  ) {
    db.media.findFirst.mockResolvedValue({
      ...(await db.media.findFirst()),
      mime_type: mime,
    });
    const response = await serveFile({ virtualPath: 'file-uid', variant, download });
    await response.body?.cancel();
    return {
      type: response.headers.get('content-type'),
      shown: response.headers.get('content-disposition')!.split(';')[0],
      policy: response.headers.get('content-security-policy'),
    };
  }

  it.each([
    ['image/jpeg', picture],
    ['image/avif', picture],
    ['image/bmp', picture],
    ['image/heic', picture],
    ['video/quicktime', media],
    ['video/x-matroska', media],
    ['audio/flac', media],
    ['audio/mp4', media],
    ['audio/ogg', media],
  ])('shows %s', async (mime, policy) => {
    expect(await serve(mime)).toEqual({ type: mime, shown: 'inline', policy });
  });

  it.each([
    ['image/svg+xml', 'image/svg+xml'],
    ['image/svg+xml;x=1', 'image/svg+xml'],
    ['IMAGE/SVG+XML', 'image/svg+xml'],
    ['video/x+xml', 'video/x+xml'],
    ['audio/x+xml', 'audio/x+xml'],
    ['text/html', 'text/html'],
    ['application/pdf', 'application/pdf'],
    ['nonsense', 'application/octet-stream'],
  ])('downloads an original saved as %s', async (saved, type) => {
    expect(await serve(saved)).toEqual({ type, shown: 'attachment', policy: strict });
  });

  it('serves a saved type without its parameters and capitals', async () => {
    expect(await serve('IMAGE/PNG; x=1')).toMatchObject({ type: 'image/png', shown: 'inline' });
  });

  it('shows a PDF preview without a sandbox, which Chrome would refuse', async () => {
    expect(await serve('application/pdf', 'preview')).toEqual({
      type: 'application/pdf',
      shown: 'inline',
      policy: "frame-ancestors 'self'",
    });
  });

  it('downloads the preview of a video with a type browsers do not know', async () => {
    db.mediaJob.findUnique.mockResolvedValue(null);
    expect(await serve('video/x+xml', 'preview')).toMatchObject({
      shown: 'attachment',
      policy: strict,
    });
  });

  it('keeps the strict policy on anything asked for as a download', async () => {
    expect(await serve('video/mp4', 'original', true)).toMatchObject({
      shown: 'attachment',
      policy: strict,
    });
  });
});

describe('both originals of a Live Photo', () => {
  it('come with their own strict policy', async () => {
    db.media.findFirst.mockResolvedValue({
      ...(await db.media.findFirst()),
      timeline_at: new Date(),
      live_clip: { filename: 'test.mov', file_data: filePath },
    });
    const response = await serveFile({
      virtualPath: 'file-uid',
      variant: 'original',
      download: true,
    });
    await response.body?.cancel();
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'self'; sandbox",
    );
  });
});

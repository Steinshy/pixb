import path from 'path';
import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/server/storageStatus', () => ({ assertStorageCapacity: vi.fn() }));

const fsMock = vi.hoisted(() => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  copyFile: vi.fn(),
  unlink: vi.fn(),
  stat: vi.fn(),
  rm: vi.fn(),
  rmdir: vi.fn(),
  readdir: vi.fn(),
  open: vi.fn().mockResolvedValue({
    read: vi.fn().mockResolvedValue({ bytesRead: 0, buffer: Buffer.alloc(4100) }),
    close: vi.fn().mockResolvedValue(undefined),
  }),
}));

const randomBytesMock = vi.hoisted(() => vi.fn(() => Buffer.alloc(16, 1)));
// ffprobe answers with `probe.transfer` and `probe.dolby`; `probe.ffmpegFailures` makes that many FFmpeg runs fail.
const probe = vi.hoisted(() => ({ transfer: '', dolby: 0, ffmpegFailures: 0 }));
const spawnMock = vi.hoisted(() =>
  vi.fn((command: string, _args: string[]) => {
    const stdout = new EventEmitter();
    const child: EventEmitter & { kill: ReturnType<typeof vi.fn>; stdout: EventEmitter } =
      Object.assign(new EventEmitter(), { kill: vi.fn(), stdout });
    const isProbe = /ffprobe/.test(command);
    const fail = !isProbe && probe.ffmpegFailures > 0 && probe.ffmpegFailures--;
    setImmediate(() => {
      if (isProbe)
        stdout.emit(
          'data',
          JSON.stringify({
            streams: [
              {
                ...(probe.transfer && { color_transfer: probe.transfer }),
                ...(probe.dolby && { side_data_list: [{ dv_profile: probe.dolby }] }),
              },
            ],
          }),
        );
      child.emit('close', fail ? 1 : 0);
    });
    return child;
  }),
);
type FakeProcess = EventEmitter & {
  kill: ReturnType<typeof vi.fn>;
  stdout: EventEmitter;
  stderr: EventEmitter;
};
/** The next FFmpeg or ffprobe run does what `act` says, once PixB listens to it. */
function nextProcess(act: (child: FakeProcess) => void) {
  const child: FakeProcess = Object.assign(new EventEmitter(), {
    kill: vi.fn(),
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
  });
  spawnMock.mockImplementationOnce(() => {
    setImmediate(() => act(child));
    return child;
  });
  return child;
}
const ffmpegCalls = () => spawnMock.mock.calls.filter(([command]) => !/ffprobe/.test(command));

const sharpInstance = {
  metadata: vi.fn(),
  autoOrient: vi.fn().mockReturnThis(),
  resize: vi.fn().mockReturnThis(),
  toFormat: vi.fn().mockReturnThis(),
  toFile: vi.fn(),
  toBuffer: vi.fn(),
};

const sharpMock = vi.hoisted(() => vi.fn(() => sharpInstance));
const fileTypeMock = vi.hoisted(() => vi.fn().mockResolvedValue(null));

vi.mock('fs/promises', () => fsMock);
vi.mock('crypto', () => ({
  default: { randomBytes: randomBytesMock },
}));
vi.mock('sharp', () => ({
  default: sharpMock,
}));
vi.mock('child_process', () => ({
  spawn: spawnMock,
}));
vi.mock('file-type', () => ({
  fileTypeFromBuffer: fileTypeMock,
}));

describe('media storage helpers', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    delete process.env.FFMPEG_PATH;
    delete process.env.FFMPEG_BIN;
    // Reset stat mock to clear any leftover mockResolvedValueOnce queue
    fsMock.stat.mockReset();
    sharpInstance.metadata.mockResolvedValue({ width: 100, height: 100, size: 1000 });
    sharpInstance.toFile.mockResolvedValue(undefined);
    sharpInstance.toBuffer.mockResolvedValue(Buffer.from('a whole picture'));
    fsMock.open.mockResolvedValue({
      read: vi.fn().mockResolvedValue({ bytesRead: 0, buffer: Buffer.alloc(4100) }),
      close: vi.fn().mockResolvedValue(undefined),
    });
    fsMock.stat.mockResolvedValue({ size: 999 });
    fileTypeMock.mockResolvedValue(null);
    probe.transfer = '';
    probe.dolby = 0;
    probe.ffmpegFailures = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('builds thumbnail path', async () => {
    const { getMediaThumbnailPath } = await import('@/lib/server/medias/storage');
    const thumbPath = getMediaThumbnailPath(
      path.join('storage', 'uploads', '1', 'media', 'file.jpg'),
    );
    expect(thumbPath).toContain(
      path.join('storage', 'uploads', '1', 'media', 'thumbnails', 'file.webp'),
    );
  });

  it('builds cover path', async () => {
    const { getMediaCoverPath } = await import('@/lib/server/medias/storage');
    const coverPath = getMediaCoverPath(path.join('storage', 'uploads', '1', 'media', 'file.mp4'));
    expect(coverPath).toContain(
      path.join('storage', 'uploads', '1', 'media', 'covers', 'file.webp'),
    );
  });

  it('returns existing generated thumbnail and cover paths', async () => {
    const { ensureMediaThumbnail, ensureMediaCover } = await import('@/lib/server/medias/storage');
    fsMock.stat.mockResolvedValue({ size: 999 });

    await expect(ensureMediaThumbnail('/tmp/photo.png', 'image/png')).resolves.toBe(
      path.join('/tmp', 'thumbnails', 'photo.webp'),
    );
    await expect(ensureMediaCover('/tmp/video.mp4', 'video/mp4')).resolves.toBe(
      path.join('/tmp', 'covers', 'video.webp'),
    );

    expect(spawnMock).not.toHaveBeenCalled();
    expect(sharpMock).not.toHaveBeenCalled();
  });

  it('returns null for thumbnail and cover unsupported mime types', async () => {
    const { ensureMediaThumbnail, ensureMediaCover } = await import('@/lib/server/medias/storage');

    await expect(ensureMediaThumbnail('/tmp/notes.txt', 'text/plain')).resolves.toBeNull();
    await expect(ensureMediaCover('/tmp/photo.png', 'image/png')).resolves.toBeNull();
  });

  it('generates missing image thumbnails on demand', async () => {
    fsMock.stat.mockRejectedValueOnce(new Error('missing'));
    const { ensureMediaThumbnail } = await import('@/lib/server/medias/storage');

    await expect(ensureMediaThumbnail('/tmp/photo.png', 'image/png')).resolves.toBe(
      path.join('/tmp', 'thumbnails', 'photo.webp'),
    );

    expect(sharpInstance.resize).toHaveBeenCalled();
  });

  it('extracts one video frame for both preview sizes and removes the intermediate', async () => {
    const { generateMediaPreview } = await import('@/lib/server/medias/storage');

    await generateMediaPreview('/tmp/clip.mp4', 'video/mp4');

    expect(ffmpegCalls()).toHaveLength(1);
    expect(sharpInstance.toFile).toHaveBeenCalledWith(path.join('/tmp', 'thumbnails', 'clip.webp'));
    expect(sharpInstance.toFile).toHaveBeenCalledWith(path.join('/tmp', 'covers', 'clip.webp'));
    expect(sharpInstance.resize).toHaveBeenCalledWith(200, 200, expect.any(Object));
    // The poster keeps the video's shape (no crop, no enlarging); the thumbnail is a square crop.
    expect(sharpInstance.resize).toHaveBeenCalledWith(1280, 1280, {
      fit: 'inside',
      withoutEnlargement: true,
    });
    expect(fsMock.rm).toHaveBeenCalledWith(expect.stringContaining('.frame-'), { force: true });
  });

  it('shares frame extraction between background and concurrent on-demand requests', async () => {
    fsMock.stat.mockImplementation(async (file) => ({
      size: String(file).endsWith('.webp') ? 0 : 999,
    }));
    const storage = await import('@/lib/server/medias/storage');
    await Promise.all([
      storage.generateMediaPreview('/tmp/clip.mp4', 'video/mp4'),
      storage.ensureMediaThumbnail('/tmp/clip.mp4', 'video/mp4'),
      storage.ensureMediaCover('/tmp/clip.mp4', 'video/mp4'),
    ]);
    expect(ffmpegCalls()).toHaveLength(1);
    expect(sharpInstance.toFile).toHaveBeenCalledTimes(2);
  });

  // Regression: the worker and the routes each load this module, so a photo opened right after its
  // upload was decoded twice into one temporary file, and neither run could read it.
  it.each([
    ['clip.mp4', 'video/mp4'],
    ['IMG_0001.heic', 'image/heic'],
  ])('shares one decode of %s between two copies of this module', async (name, type) => {
    const worker = await import('@/lib/server/medias/storage');
    vi.resetModules();
    const route = await import('@/lib/server/medias/storage');
    expect(route).not.toBe(worker);
    await Promise.all(
      [worker, route].map((storage) => storage.generateMediaPreview(`/tmp/${name}`, type)),
    );
    expect(ffmpegCalls()).toHaveLength(1);
    expect(sharpInstance.toFile).toHaveBeenCalledTimes(2);
  });

  it('cleans up a failed frame extraction and permits a later retry', async () => {
    probe.ffmpegFailures = 2;
    const storage = await import('@/lib/server/medias/storage');
    await expect(storage.generateMediaPreview('/tmp/clip.mp4', 'video/mp4')).rejects.toThrow(
      'ffmpeg exited with code 1',
    );
    expect(sharpMock).not.toHaveBeenCalled();
    expect(fsMock.rm).toHaveBeenCalledWith(expect.stringContaining('.frame-'), { force: true });
    await storage.generateMediaPreview('/tmp/clip.mp4', 'video/mp4');
    expect(ffmpegCalls()).toHaveLength(3);
    expect(sharpInstance.toFile).toHaveBeenCalledTimes(2);
  });

  // A random name would leave the first file behind for good; the file's own name gets overwritten.
  it.each([
    ['video frame', 'mp4', 'video/mp4', '.frame-'],
    ['decoded photo', 'heic', 'image/heic', '.raster-'],
  ])('replaces the %s a crashed server left behind', async (_, ext, type, prefix) => {
    const { generateMediaPreview } = await import('@/lib/server/medias/storage');
    for (const name of ['one', 'other']) await generateMediaPreview(`/tmp/${name}.${ext}`, type);
    const written = ffmpegCalls().map(([, args]) => path.basename(args.at(-1)!));
    expect(written).toEqual([`${prefix}one.png`, `${prefix}other.png`]);
  });

  it('cleans up the intermediate if image processing fails', async () => {
    sharpInstance.toFile.mockRejectedValueOnce(new Error('disk full'));
    const { generateMediaPreview } = await import('@/lib/server/medias/storage');
    await expect(generateMediaPreview('/tmp/clip.mp4', 'video/mp4')).rejects.toThrow('disk full');
    expect(fsMock.rm).toHaveBeenCalledWith(expect.stringContaining('.frame-'), { force: true });
  });

  it.each(['thumb', 'cover'] as const)(
    'retries the first frame for an empty %s from a short video',
    async (variant) => {
      const storage = await import('@/lib/server/medias/storage');
      const target =
        variant === 'thumb'
          ? storage.getMediaThumbnailPath('/tmp/short.mp4')
          : storage.getMediaCoverPath('/tmp/short.mp4');
      let frameReads = 0;
      fsMock.stat.mockImplementation(async (file) => ({
        size: file === target || (String(file).includes('.frame-') && ++frameReads === 1) ? 8 : 999,
      }));
      const result = await (
        variant === 'thumb' ? storage.ensureMediaThumbnail : storage.ensureMediaCover
      )('/tmp/short.mp4', 'video/mp4');
      expect(result).toBe(target);
      expect(spawnMock.mock.calls.some(([, args]) => args.includes('00:00:00.000'))).toBe(true);
    },
  );

  it('makes nothing for a file that has no picture', async () => {
    const { generateMediaPreview, ensureMediaPreview } =
      await import('@/lib/server/medias/storage');
    await generateMediaPreview('/tmp/song.mp3', 'audio/mpeg');
    await expect(ensureMediaPreview('/tmp/song.mp3', 'audio/mpeg')).resolves.toBeNull();
    expect(spawnMock).not.toHaveBeenCalled();
    expect(sharpMock).not.toHaveBeenCalled();
  });

  it('refuses to make a thumbnail of an image over 100 MB, once', async () => {
    sharpInstance.metadata.mockResolvedValue({ size: 100 * 1024 * 1024 + 1 });
    fsMock.stat.mockRejectedValue(new Error('missing'));
    const storage = await import('@/lib/server/medias/storage');
    await storage.generateMediaPreview('/tmp/huge.png', 'image/png');
    expect(sharpInstance.toBuffer).not.toHaveBeenCalled();
    expect(fsMock.writeFile).toHaveBeenCalledWith(
      storage.getMediaThumbnailPath('/tmp/huge.png'),
      'none',
    );
  });

  it('says how to fix a missing ffmpeg, and looks for it only once', async () => {
    fsMock.stat.mockRejectedValue(new Error('missing'));
    const storage = await import('@/lib/server/medias/storage');
    await expect(storage.generateMediaPreview('/tmp/a.heic', 'image/heic')).rejects.toThrow(
      'set FFMPEG_PATH or install ffmpeg',
    );
    await expect(storage.runFfprobe('/tmp/a.mp4', [])).resolves.toBeNull();
    fsMock.stat.mockClear();
    await expect(storage.resolveFfmpegBinaryPath()).resolves.toBeNull();
    expect(fsMock.stat).not.toHaveBeenCalled();
  });

  it('looks for the Windows development binary on Windows', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
    try {
      const { resolveFfmpegBinaryPath } = await import('@/lib/server/medias/storage');
      await expect(resolveFfmpegBinaryPath()).resolves.toMatch(/ffmpeg-static.ffmpeg\.exe$/);
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });

  describe('a decoder that misbehaves', () => {
    afterEach(() => vi.useRealTimers());

    it("reports the end of ffmpeg's own message", async () => {
      nextProcess((child) => {
        child.stderr.emit('data', Buffer.from(`${'x'.repeat(500)} moov atom `));
        child.stderr.emit('data', 'not found\n');
        child.emit('close', 1);
      });
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      const failure = await generateMediaPreview('/tmp/a.heic', 'image/heic').catch(String);
      expect(failure).toMatch(/exited with code 1: x+ moov atom not found$/);
      expect(failure).toHaveLength('Error: ffmpeg exited with code 1: '.length + 400);
    });

    it('fails when ffmpeg cannot start', async () => {
      nextProcess((child) => child.emit('error', new Error('spawn EACCES')));
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await expect(generateMediaPreview('/tmp/a.heic', 'image/heic')).rejects.toThrow('EACCES');
    });

    it('stops ffmpeg after 45 seconds', async () => {
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const child = nextProcess(() => vi.advanceTimersByTime(45_000));
      await expect(generateMediaPreview('/tmp/a.heic', 'image/heic')).rejects.toThrow('timed out');
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    });

    it('knows nothing about a file when ffprobe cannot start, stalls or prints nothing', async () => {
      const { runFfprobe } = await import('@/lib/server/medias/storage');
      nextProcess((child) => child.emit('error', new Error('spawn EACCES')));
      await expect(runFfprobe('/tmp/a.mp4', [])).resolves.toBeNull();
      nextProcess((child) => {
        child.stdout.emit('data', Buffer.from(' \n'));
        child.emit('close', 0);
      });
      await expect(runFfprobe('/tmp/a.mp4', [])).resolves.toBeNull();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const child = nextProcess(() => vi.advanceTimersByTime(15_000));
      await expect(runFfprobe('/tmp/a.mp4', [])).resolves.toBeNull();
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    });

    it('still makes a poster when ffprobe finds no video stream', async () => {
      nextProcess((child) => {
        child.stdout.emit('data', '{"streams":[]}');
        child.emit('close', 0);
      });
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await generateMediaPreview('/tmp/clip.mp4', 'video/mp4');
      expect(sharpInstance.toFile).toHaveBeenCalledTimes(2);
    });
  });

  it('uses configured ffmpeg binary for video previews', async () => {
    process.env.FFMPEG_PATH = '/opt/pixb/bin/ffmpeg';
    const { generateMediaPreview } = await import('@/lib/server/medias/storage');

    await generateMediaPreview('/tmp/clip.mp4', 'video/mp4');

    expect(spawnMock).toHaveBeenCalledWith(
      '/opt/pixb/bin/ffmpeg',
      expect.any(Array),
      expect.any(Object),
    );
  });

  it('falls back to FFMPEG_BIN when FFMPEG_PATH is unavailable', async () => {
    process.env.FFMPEG_PATH = '/invalid/ffmpeg';
    process.env.FFMPEG_BIN = '/opt/pixb/bin/ffmpeg';
    fsMock.stat.mockRejectedValueOnce(new Error('missing'));
    const { generateMediaPreview } = await import('@/lib/server/medias/storage');

    await generateMediaPreview('/tmp/clip.mp4', 'video/mp4');
    expect(spawnMock).toHaveBeenCalledWith(
      '/opt/pixb/bin/ffmpeg',
      expect.any(Array),
      expect.any(Object),
    );
  });

  it('uses system ffmpeg without looking for the development binary in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { generateMediaPreview } = await import('@/lib/server/medias/storage');

    await generateMediaPreview('/tmp/clip.mp4', 'video/mp4');
    expect(spawnMock).toHaveBeenCalledWith(
      '/usr/bin/ffmpeg',
      expect.any(Array),
      expect.any(Object),
    );
  });

  it('makes the folder again when it was removed just before the move', async () => {
    const { storeMediaFileFromPath } = await import('@/lib/server/medias/storage');
    fsMock.rename.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'ENOENT' }));

    const result = await storeMediaFileFromPath('/tmp/source.txt', 'source.txt', 'text/plain', 3n);

    expect(fsMock.mkdir).toHaveBeenCalledTimes(2);
    expect(fsMock.mkdir).toHaveBeenLastCalledWith(path.dirname(result.path), { recursive: true });
    expect(fsMock.rename).toHaveBeenLastCalledWith('/tmp/source.txt', result.path);
    expect(fsMock.rename).toHaveBeenCalledTimes(2);
  });

  it('moves file from path with EXDEV fallback', async () => {
    const { storeMediaFileFromPath } = await import('@/lib/server/medias/storage');
    fsMock.rename.mockRejectedValueOnce({ code: 'EXDEV' });
    fsMock.stat.mockImplementation(() => Promise.resolve({ size: 12 }));

    const result = await storeMediaFileFromPath('/tmp/source.txt', 'source.txt', 'text/plain', 3n);

    expect(fsMock.stat).toHaveBeenCalled();
    expect(fsMock.copyFile).toHaveBeenCalled();
    expect(fsMock.unlink).toHaveBeenCalled();
    expect(result.size).toBe(12);
  });

  it('removes a partial cross-filesystem copy on disk-full failure without deleting the source', async () => {
    const { storeMediaFileFromPath } = await import('@/lib/server/medias/storage');
    fsMock.rename.mockRejectedValueOnce({ code: 'EXDEV' });
    fsMock.copyFile.mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'ENOSPC' }));
    await expect(
      storeMediaFileFromPath('/tmp/source.txt', 'source.txt', 'text/plain', 3n),
    ).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(fsMock.unlink).not.toHaveBeenCalled();
    expect(fsMock.rm).toHaveBeenCalledWith(expect.any(String), { force: true });
    expect(fsMock.rm.mock.calls.every(([file]) => file !== '/tmp/source.txt')).toBe(true);
  });

  it('reports why a file could not be stored even when its cleanup fails too', async () => {
    const { storeMediaFileFromPath } = await import('@/lib/server/medias/storage');
    fsMock.rename.mockRejectedValueOnce(new Error('disk full'));
    fsMock.rm.mockRejectedValueOnce(new Error('cleanup failed'));
    await expect(
      storeMediaFileFromPath('/tmp/source.txt', 'source.txt', 'text/plain', 3n),
    ).rejects.toThrow('disk full');
  });

  it.each([
    ['photo', 'image/png', 'photo', '.png'],
    ['', 'image/png', 'upload', '.png'],
    ['\u0001', 'image/png', 'upload.png', '.png'],
    ['camera.raw', '', 'camera.raw', '.raw'],
    ['mystery', '', 'mystery', ''],
  ])('stores %j of type "%s" as "%s"', async (name, type, filename, extension) => {
    const { storeMediaFileFromPath } = await import('@/lib/server/medias/storage');
    const stored = await storeMediaFileFromPath('/tmp/source', name, type, 3n);
    expect(stored).toMatchObject({
      filename,
      extension,
      mimeType: type || 'application/octet-stream',
    });
    expect(path.extname(stored.path)).toBe(extension);
  });

  it('throws non-EXDEV move failures', async () => {
    const { storeMediaFileFromPath } = await import('@/lib/server/medias/storage');
    fsMock.rename.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'EACCES' }));

    await expect(
      storeMediaFileFromPath('/tmp/source.txt', 'source.txt', 'text/plain', 3n),
    ).rejects.toThrow('denied');

    expect(fsMock.copyFile).not.toHaveBeenCalled();
  });

  it('rejects binary content declared as text', async () => {
    const { storeMediaFileFromPath, MagicByteError } = await import('@/lib/server/medias/storage');
    fsMock.rename.mockResolvedValueOnce(undefined);
    fsMock.open.mockResolvedValueOnce({
      read: vi.fn().mockImplementation(async (buffer: Buffer) => {
        buffer[0] = 0;
        return { bytesRead: 1, buffer };
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      storeMediaFileFromPath('/tmp/source.txt', 'source.txt', 'text/plain', 3n),
    ).rejects.toBeInstanceOf(MagicByteError);
  });

  it('rejects path uploads whose detected MIME category does not match the declaration', async () => {
    const { storeMediaFileFromPath, MagicByteError } = await import('@/lib/server/medias/storage');
    fileTypeMock.mockResolvedValueOnce({ mime: 'application/pdf', ext: 'pdf' });
    await expect(
      storeMediaFileFromPath('/tmp/photo.png', 'photo.png', 'image/png', 1n),
    ).rejects.toBeInstanceOf(MagicByteError);
    expect(fsMock.rm).toHaveBeenCalled();
  });

  it('deletes nothing for a file that was never stored', async () => {
    const { deleteMediaFiles } = await import('@/lib/server/medias/storage');
    await deleteMediaFiles(null);
    expect(fsMock.rm).not.toHaveBeenCalled();
  });

  it('keeps the folders that still hold other files', async () => {
    const { deleteMediaFiles } = await import('@/lib/server/medias/storage');
    fsMock.readdir.mockResolvedValue(['other.jpg']);
    await deleteMediaFiles('/uploads/4/media/file.jpg');
    const removed = fsMock.rm.mock.calls.map(([target]) => String(target));
    expect(removed).toContain('/uploads/4/media/file.jpg');
    expect(removed.every((target) => path.extname(target))).toBe(true);
  });

  it('deletes media files and prunes empty directories', async () => {
    const { deleteMediaFiles } = await import('@/lib/server/medias/storage');
    const filePath = path.join('storage', 'test-uploads', '4', 'media', 'file.jpg');
    fsMock.readdir.mockResolvedValue([]);

    await deleteMediaFiles(filePath);

    expect(fsMock.rm).toHaveBeenCalledWith(filePath, { force: true });
    const thumbPath = path.join('storage', 'test-uploads', '4', 'media', 'thumbnails', 'file.webp');
    expect(fsMock.rm).toHaveBeenCalledWith(thumbPath, { force: true });
    const coverPath = path.join('storage', 'test-uploads', '4', 'media', 'covers', 'file.webp');
    expect(fsMock.rm).toHaveBeenCalledWith(coverPath, { force: true });
    const previewPath = path.join('storage', 'test-uploads', '4', 'media', 'previews', 'file.webp');
    expect(fsMock.rm).toHaveBeenCalledWith(previewPath, { force: true });
    const mediaDir = path.dirname(filePath);
    expect(fsMock.rmdir).toHaveBeenCalledWith(path.join(mediaDir, 'thumbnails'));
    expect(fsMock.rmdir).toHaveBeenCalledWith(mediaDir);
  });

  describe('HDR video posters', () => {
    const filters = () =>
      ffmpegCalls().map(([, args]) => (args as string[])[(args as string[]).indexOf('-vf') + 1]);

    it.each(['arib-std-b67', 'smpte2084'])(
      'tone-maps a %s video to SDR so its poster keeps its colors',
      async (transfer) => {
        probe.transfer = transfer;
        const { generateMediaPreview } = await import('@/lib/server/medias/storage');
        await generateMediaPreview('/tmp/hdr.mov', 'video/quicktime');
        expect(filters()).toHaveLength(1);
        expect(filters()[0]).toMatch(
          /^scale=.*,setsar=1,zscale=t=linear:npl=203,.*tonemap=tonemap=mobius:param=0.5/,
        );
        const probeCall = spawnMock.mock.calls.find(([command]) => /ffprobe/.test(command))!;
        expect(probeCall[1]).toEqual(
          expect.arrayContaining(['-protocol_whitelist', 'file', '/tmp/hdr.mov']),
        );
      },
    );

    it('gives a Dolby Vision profile 5 poster its real colors', async () => {
      probe.dolby = 5;
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await generateMediaPreview('/tmp/film.mp4', 'video/mp4');
      expect(filters()).toEqual([expect.stringMatching(/mergeplanes=.*colorchannelmixer=/)]);
    });

    it.each(['bt709', ''])('leaves an SDR (%s) video untouched', async (transfer) => {
      probe.transfer = transfer;
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await generateMediaPreview('/tmp/sdr.mp4', 'video/mp4');
      expect(filters()).toEqual([expect.not.stringContaining('tonemap')]);
    });

    it('skips probing with an FFmpeg that has no ffprobe beside it', async () => {
      probe.transfer = 'arib-std-b67';
      fsMock.stat.mockImplementation(async (file) => {
        if (/ffprobe/.test(String(file))) throw new Error('missing');
        return { size: 999 };
      });
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await generateMediaPreview('/tmp/hdr.mov', 'video/quicktime');
      expect(spawnMock.mock.calls.some(([command]) => /ffprobe/.test(command))).toBe(false);
      expect(filters()).toEqual([expect.not.stringContaining('tonemap')]);
    });

    it('falls back to an untonemapped poster when the FFmpeg cannot tone-map', async () => {
      probe.transfer = 'arib-std-b67';
      probe.ffmpegFailures = 2; // the tone-mapped attempt at 1 s and at the first frame
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await generateMediaPreview('/tmp/hdr.mov', 'video/quicktime');
      expect(filters()).toEqual([
        expect.stringContaining('tonemap'),
        expect.stringContaining('tonemap'),
        expect.not.stringContaining('tonemap'),
      ]);
      expect(sharpInstance.toFile).toHaveBeenCalledTimes(2);
    });

    it('treats a failed probe as SDR', async () => {
      probe.transfer = 'arib-std-b67';
      spawnMock.mockImplementationOnce(() => {
        const child = Object.assign(new EventEmitter(), {
          kill: vi.fn(),
          stdout: new EventEmitter(),
        });
        setImmediate(() => child.emit('close', 1));
        return child;
      });
      const { generateMediaPreview } = await import('@/lib/server/medias/storage');
      await generateMediaPreview('/tmp/hdr.mov', 'video/quicktime');
      expect(filters()).toEqual([expect.not.stringContaining('tonemap')]);
    });
  });

  describe('HEIC/HEIF originals', () => {
    const thumb = path.join('/tmp', 'thumbnails', 'IMG_0001.webp');
    const preview = path.join('/tmp', 'previews', 'IMG_0001.webp');

    it('decodes once with FFmpeg into a thumbnail and a browser preview', async () => {
      fsMock.stat.mockImplementation(async (file) => ({
        size: String(file).endsWith('.webp') ? 0 : 999,
      }));
      const { ensureMediaThumbnail } = await import('@/lib/server/medias/storage');

      await expect(ensureMediaThumbnail('/tmp/IMG_0001.heic', 'image/heic')).resolves.toBe(thumb);

      expect(spawnMock).toHaveBeenCalledTimes(1);
      const args = spawnMock.mock.calls[0][1];
      expect(args).toEqual(expect.arrayContaining(['-i', '/tmp/IMG_0001.heic', '-c:v', 'png']));
      expect(args).not.toContain('-ss');
      // Regression: FFmpeg refuses -vf on a tile-grid image, whose tiles it joins in its own
      // complex filtergraph, so gridded iPhone photos got no thumbnail or preview.
      expect(args).not.toContain('-vf');
      // The decoded PNG, not the HEIC Sharp can't read, is what gets resized.
      expect(sharpMock).not.toHaveBeenCalledWith('/tmp/IMG_0001.heic');
      expect(sharpMock).toHaveBeenCalledWith(expect.stringContaining('.raster-'));
      expect(sharpInstance.resize).toHaveBeenCalledWith(200, 200, expect.any(Object));
      expect(sharpInstance.resize).toHaveBeenCalledWith(2048, 2048, {
        fit: 'inside',
        withoutEnlargement: true,
      });
      expect(sharpInstance.toFile).toHaveBeenCalledWith(thumb);
      expect(sharpInstance.toFile).toHaveBeenCalledWith(preview);
      expect(fsMock.rm).toHaveBeenCalledWith(expect.stringContaining('.raster-'), { force: true });
    });

    it('shares one decode between upload work and concurrent thumbnail and preview requests', async () => {
      fsMock.stat.mockImplementation(async (file) => ({
        size: String(file).endsWith('.webp') ? 0 : 999,
      }));
      const storage = await import('@/lib/server/medias/storage');
      const [, thumbPath, previewPath] = await Promise.all([
        storage.generateMediaPreview('/tmp/IMG_0001.heic', 'image/heic'),
        storage.ensureMediaThumbnail('/tmp/IMG_0001.heic', 'image/heic'),
        storage.ensureMediaPreview('/tmp/IMG_0001.heic', 'image/heic'),
      ]);
      expect(thumbPath).toBe(thumb);
      expect(previewPath).toBe(preview);
      expect(spawnMock).toHaveBeenCalledTimes(1);
      expect(sharpInstance.toFile).toHaveBeenCalledTimes(2);
    });

    it('returns an existing preview without decoding again', async () => {
      const { ensureMediaPreview } = await import('@/lib/server/medias/storage');
      await expect(ensureMediaPreview('/tmp/IMG_0001.heif', 'image/heif')).resolves.toBe(preview);
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('makes no preview for images browsers already display', async () => {
      const { ensureMediaPreview } = await import('@/lib/server/medias/storage');
      await expect(ensureMediaPreview('/tmp/photo.jpg', 'image/jpeg')).resolves.toBeNull();
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('cleans up a failed decode, never touches the original, and allows a retry', async () => {
      fsMock.stat.mockImplementation(async (file) => ({
        size: String(file).endsWith('.webp') ? 0 : 999,
      }));
      spawnMock.mockImplementationOnce(() => {
        const child = Object.assign(new EventEmitter(), {
          kill: vi.fn(),
          stdout: new EventEmitter(),
        });
        setImmediate(() => child.emit('close', 1));
        return child;
      });
      const storage = await import('@/lib/server/medias/storage');
      await expect(storage.ensureMediaPreview('/tmp/IMG_0001.heic', 'image/heic')).rejects.toThrow(
        'ffmpeg exited with code 1',
      );
      expect(sharpMock).not.toHaveBeenCalled();
      expect(fsMock.rm).toHaveBeenCalledWith(expect.stringContaining('.raster-'), { force: true });
      expect(fsMock.rm).not.toHaveBeenCalledWith('/tmp/IMG_0001.heic', expect.anything());
      await expect(storage.ensureMediaPreview('/tmp/IMG_0001.heic', 'image/heic')).resolves.toBe(
        preview,
      );
      expect(spawnMock).toHaveBeenCalledTimes(2);
    });
  });
});

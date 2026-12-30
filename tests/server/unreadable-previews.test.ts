import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/server/storageStatus', () => ({ assertStorageCapacity: vi.fn() }));
const spawn = vi.hoisted(() => vi.fn());
vi.mock('child_process', () => ({ spawn }));

import {
  ensureMediaCover,
  ensureMediaPreview,
  ensureMediaThumbnail,
  generateMediaPreview,
  getMediaCoverPath,
  getMediaPreviewPath,
  getMediaThumbnailPath,
} from '@/lib/server/medias/storage';

// Sharp keeps files open in its cache, and Windows can't delete an open file.
sharp.cache(false);

type Ending = { code: number | null; message?: string; frame?: Buffer };
let endings: Ending[];
let runs: string[][];
let dir: string;

// Real files and a real Sharp; only FFmpeg is played, with what FFmpeg 9.1 and 7.0 really answer.
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-unreadable-'));
  vi.stubEnv('FFMPEG_PATH', process.execPath); // Any file that exists; there is no ffprobe beside it.
  endings = [];
  runs = [];
  spawn.mockImplementation((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      kill: vi.fn(),
      stderr: new EventEmitter(),
    });
    const { code, message = '', frame } = endings[Math.min(runs.length, endings.length - 1)];
    runs.push(args);
    setImmediate(() => {
      if (frame) writeFileSync(args.at(-1)!, frame);
      child.stderr.emit('data', message);
      child.emit('close', code);
    });
    return child;
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const save = async (name: string, content: string | Buffer = 'not a picture') => {
  const file = path.join(dir, name);
  await writeFile(file, content);
  return file;
};
const picture = () =>
  sharp({ create: { width: 300, height: 200, channels: 3, background: '#c02010' } });
const INVALID = 'Error opening input: Invalid data found when processing input';

describe('a picture that can never be made', () => {
  it.each([
    ['damaged', async () => (await picture().jpeg().toBuffer()).subarray(0, 400), 'image/jpeg'],
    ['empty', async () => Buffer.alloc(0), 'image/png'],
    ['of a kind Sharp cannot read', async () => Buffer.from('8BPS'), 'image/vnd.adobe.photoshop'],
  ])('is tried once for a file that is %s', async (_, content, mime) => {
    const file = await save('photo.bin', await content());
    await generateMediaPreview(file, mime);
    const { mtimeMs } = await stat(getMediaThumbnailPath(file));
    await expect(ensureMediaThumbnail(file, mime)).resolves.toBeNull();
    expect((await stat(getMediaThumbnailPath(file))).mtimeMs).toBe(mtimeMs);
  });

  it('says so on the visit that finds out, for a TIFF and its preview', async () => {
    const file = await save('scan.tif');
    await expect(ensureMediaPreview(file, 'image/tiff')).resolves.toBeNull();
    await expect(ensureMediaThumbnail(file, 'image/tiff')).resolves.toBeNull();
  });

  it.each([
    ['is damaged', 183, INVALID],
    ['fails at every frame', 69, 'Terminating thread with error: Invalid data found'],
    ['is only sound', 234, "Stream map '' matches no streams."],
    ['has no frame at all', 0, ''],
  ])('is tried once for a video that %s', async (_, code, message) => {
    endings = [{ code, message }];
    const file = await save('clip.mp4');
    await generateMediaPreview(file, 'video/mp4');
    const tries = runs.length;
    await expect(ensureMediaThumbnail(file, 'video/mp4')).resolves.toBeNull();
    await expect(ensureMediaCover(file, 'video/mp4')).resolves.toBeNull();
    expect(runs).toHaveLength(tries);
  });

  it('is remembered for both pictures of a HEIC, keeping one that was made before', async () => {
    endings = [{ code: 183, message: INVALID }];
    const file = await save('IMG_0001.heic');
    const thumbnail = getMediaThumbnailPath(file);
    await mkdir(path.dirname(thumbnail), { recursive: true });
    await writeFile(thumbnail, 'made by an earlier version');
    await expect(ensureMediaPreview(file, 'image/heic')).resolves.toBeNull();
    await expect(ensureMediaPreview(file, 'image/heic')).resolves.toBeNull();
    expect(runs).toHaveLength(1);
    await expect(ensureMediaThumbnail(file, 'image/heic')).resolves.toBe(thumbnail);
    expect(await readFile(thumbnail, 'utf8')).toBe('made by an earlier version');
  });
});

describe('a picture that could not be made this time', () => {
  it.each([
    ['the disk is full', 228, 'Error muxing a packet: No space left on device'],
    ['the disk fails while reading', 183, `Input/output error\n${INVALID}`],
    ['memory runs out', 69, 'Cannot allocate memory'],
    ['FFmpeg is killed', null, ''],
    ['the video is missing', 254, 'Error opening input: No such file or directory'],
  ])('is tried again after %s', async (_, code, message) => {
    endings = [{ code, message }];
    const file = await save('clip.mp4');
    await expect(generateMediaPreview(file, 'video/mp4')).rejects.toThrow('ffmpeg exited');
    endings = [{ code: 0, frame: await picture().png().toBuffer() }];
    await expect(ensureMediaCover(file, 'video/mp4')).resolves.toBe(getMediaCoverPath(file));
    expect(await sharp(getMediaThumbnailPath(file)).metadata()).toMatchObject({ width: 200 });
  });

  it('is tried again when only some of the attempts blamed the video', async () => {
    endings = [{ code: null }, { code: 183, message: INVALID }];
    const file = await save('clip.mp4');
    await expect(generateMediaPreview(file, 'video/mp4')).rejects.toThrow('code null');
    await expect(stat(getMediaCoverPath(file))).rejects.toThrow('ENOENT');
  });

  it('is made once a photo that had gone missing is back', async () => {
    const file = path.join(dir, 'photo.jpg');
    await expect(ensureMediaThumbnail(file, 'image/jpeg')).rejects.toThrow('ENOENT');
    await picture().jpeg().toFile(file);
    await expect(ensureMediaThumbnail(file, 'image/jpeg')).resolves.toBe(
      getMediaThumbnailPath(file),
    );
  });

  it('is made again when a crash left an empty file in its place', async () => {
    const file = await save('photo.jpg', await picture().jpeg().toBuffer());
    const thumbnail = getMediaThumbnailPath(file);
    await mkdir(path.dirname(thumbnail), { recursive: true });
    await writeFile(thumbnail, '');
    await expect(ensureMediaThumbnail(file, 'image/jpeg')).resolves.toBe(thumbnail);
    expect(await sharp(thumbnail).metadata()).toMatchObject({ format: 'webp', width: 200 });
  });

  it('is tried again when Sharp ran out of memory', async () => {
    const file = await save('photo.jpg', await picture().jpeg().toBuffer());
    const failure = vi
      .spyOn(sharp.prototype, 'toBuffer')
      .mockRejectedValueOnce(new Error('out of memory --- size == 48MB'));
    await expect(ensureMediaThumbnail(file, 'image/jpeg')).rejects.toThrow('out of memory');
    failure.mockRestore();
    await expect(ensureMediaThumbnail(file, 'image/jpeg')).resolves.toBe(
      getMediaThumbnailPath(file),
    );
  });
});

describe('a BMP', () => {
  it.each(['image/bmp', 'image/x-ms-bmp'])(
    'gets its thumbnail through FFmpeg (%s)',
    async (mime) => {
      endings = [{ code: 0, frame: await picture().png().toBuffer() }];
      const file = await save('drawing.bmp', 'BM');
      await generateMediaPreview(file, mime);
      expect(await sharp(getMediaThumbnailPath(file)).metadata()).toMatchObject({
        format: 'webp',
        width: 200,
        height: 200,
      });
      // Browsers show the BMP itself, so there is nothing else to make.
      await expect(ensureMediaPreview(file, mime)).resolves.toBeNull();
      await expect(stat(getMediaPreviewPath(file))).rejects.toThrow('ENOENT');
      expect(runs).toHaveLength(1);
    },
  );
});

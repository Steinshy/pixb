import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const probe = vi.hoisted(() => ({ output: null as string | null }));
vi.mock('@/lib/server/medias/storage', () => ({
  runFfprobe: vi.fn(async () => probe.output),
}));

import { readMediaSize, videoDisplaySize } from '@/lib/server/medias/dimensions';
import { runFfprobe } from '@/lib/server/medias/storage';

describe('a video’s displayed size', () => {
  it.each([
    ['square pixels', { width: 1920, height: 1080, sample_aspect_ratio: '1:1' }, [1920, 1080]],
    [
      'unknown pixel shape',
      { width: 1920, height: 1080, sample_aspect_ratio: '0:1' },
      [1920, 1080],
    ],
    ['no pixel shape at all', { width: 640, height: 480 }, [640, 480]],
    [
      'wide pixels (anamorphic DV)',
      { width: 720, height: 576, sample_aspect_ratio: '64:45' },
      [1024, 576],
    ],
    [
      'a phone held upright',
      { width: 1920, height: 1080, side_data_list: [{ rotation: 90 }] },
      [1080, 1920],
    ],
    [
      'the other way up',
      { width: 1920, height: 1080, side_data_list: [{}, { rotation: -90 }] },
      [1080, 1920],
    ],
    [
      'upside down',
      { width: 1920, height: 1080, side_data_list: [{ rotation: 180 }] },
      [1920, 1080],
    ],
    [
      'rotated wide pixels, stretched before turning',
      {
        width: 720,
        height: 576,
        sample_aspect_ratio: '64:45',
        side_data_list: [{ rotation: 270 }],
      },
      [576, 1024],
    ],
  ])('handles %s', (_case, stream, [width, height]) => {
    expect(videoDisplaySize(stream)).toEqual({ width, height });
  });

  it.each([
    ['no size', {}],
    ['a zero side', { width: 0, height: 1080 }],
    ['a fractional side', { width: 19.5, height: 1080 }],
  ])('knows nothing from %s', (_case, stream) => {
    expect(videoDisplaySize(stream)).toBeNull();
  });
});

describe('reading sizes from files', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-dimensions-'));
  });
  afterAll(async () => {
    if (!path.basename(dir).startsWith('pixb-dimensions-')) throw new Error('Unsafe cleanup');
    await rm(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.clearAllMocks();
    probe.output = null;
  });
  const picture = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#c08040' } });

  it('reads a photo’s size without decoding it', async () => {
    const file = path.join(dir, 'landscape.png');
    await picture(300, 200).png().toFile(file);
    expect(await readMediaSize(file, 'image/png')).toEqual({ width: 300, height: 200 });
  });

  it('turns a photo the camera stored sideways, as it is shown', async () => {
    // Phones store portrait shots as landscape pixels with an EXIF orientation of 6 (turn 90°).
    const file = path.join(dir, 'sideways.jpg');
    await picture(400, 300).withMetadata({ orientation: 6 }).jpeg().toFile(file);
    expect(await readMediaSize(file, 'image/jpeg')).toEqual({ width: 300, height: 400 });
  });

  it('reads a video’s size from ffprobe, rotation included', async () => {
    probe.output = JSON.stringify({
      streams: [{ width: 1920, height: 1080, side_data_list: [{ rotation: 90 }] }],
    });
    expect(await readMediaSize('/storage/IMG_0001.MOV', 'video/quicktime')).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(runFfprobe).toHaveBeenCalledWith(
      '/storage/IMG_0001.MOV',
      expect.arrayContaining(['V:0', '-of', 'json']),
    );
  });

  it.each([
    ['without ffprobe', null],
    ['without a video stream', JSON.stringify({ streams: [] })],
    ['from unreadable output', 'not json'],
  ])('knows no video size %s', async (_case, output) => {
    probe.output = output;
    expect(await readMediaSize('/storage/clip.mp4', 'video/mp4')).toBeNull();
  });

  it('knows no size for damaged photos, drawings and other files', async () => {
    const broken = path.join(dir, 'broken.jpg');
    await writeFile(broken, 'not really a jpeg');
    expect(await readMediaSize(broken, 'image/jpeg')).toBeNull();
    expect(await readMediaSize(path.join(dir, 'missing.png'), 'image/png')).toBeNull();
    expect(await readMediaSize(broken, 'image/svg+xml')).toBeNull();
    expect(await readMediaSize(broken, 'application/pdf')).toBeNull();
    expect(runFfprobe).not.toHaveBeenCalled();
  });
});

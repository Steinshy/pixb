import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/server/storageStatus', () => ({ assertStorageCapacity: vi.fn() }));

import { generateMediaPreview, getMediaThumbnailPath } from '@/lib/server/medias/storage';

// Real Sharp on pictures phones and cameras really write.
describe('image thumbnails', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-thumbs-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const thumbnailOf = async (name: string, bytes: Buffer) => {
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    await generateMediaPreview(file, 'image/jpeg');
    return sharp(await readFile(getMediaThumbnailPath(file))).metadata();
  };

  it('turns a photo stored sideways the way it was taken', async () => {
    // As phones store a portrait photo: landscape pixels and an EXIF "turn 90° clockwise", so the
    // stored left half (red) is the top of the photo and the right half (blue) its bottom.
    const half = { width: 200, height: 300, channels: 3 as const };
    const blue = await sharp({ create: { ...half, background: '#0000ff' } })
      .png()
      .toBuffer();
    const stored = await sharp({
      create: { width: 400, height: 300, channels: 3, background: '#ff0000' },
    })
      .composite([{ input: blue, left: 200, top: 0 }])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const file = path.join(dir, 'portrait.jpg');
    await writeFile(file, stored);
    await generateMediaPreview(file, 'image/jpeg');
    const pixels = await sharp(await readFile(getMediaThumbnailPath(file)))
      .removeAlpha()
      .raw()
      .toBuffer();
    const at = (x: number, y: number) => [
      ...pixels.subarray((y * 200 + x) * 3, (y * 200 + x) * 3 + 3),
    ];
    expect(at(100, 20)[0]).toBeGreaterThan(200); // red on top
    expect(at(100, 20)[2]).toBeLessThan(60);
    expect(at(100, 180)[2]).toBeGreaterThan(200); // blue below
    expect(at(100, 180)[0]).toBeLessThan(60);
  });

  it('makes one for a panorama wider than 10,000 px', async () => {
    const panorama = await sharp({
      create: { width: 16_000, height: 120, channels: 3, background: '#7a9' },
    })
      .jpeg()
      .toBuffer();
    await expect(thumbnailOf('pano.jpg', panorama)).resolves.toMatchObject({
      width: 200,
      height: 200,
    });
  });
});

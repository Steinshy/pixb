import { mkdtemp, readFile, rm, stat, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ensureMediaPreview,
  ensureMediaThumbnail,
  generateMediaPreview,
} from '@/lib/server/medias/storage';

// Sharp keeps files open in its cache, and Windows can't delete an open file.
sharp.cache(false);

const RED = [220, 30, 20];
const BLUE = [20, 40, 210];
/** Red on the left, blue on the right. */
function picture(width: number, height: number, [left, right] = [RED, BLUE]) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let at = 0; at < width * height; at++)
    pixels.set(at % width < width / 2 ? left : right, at * 3);
  return pixels;
}
const image = (width: number, height: number) =>
  sharp(picture(width, height), { raw: { width, height, channels: 3 } });

/** The colour at a place of the picture, from 0 to 1. */
async function colour(file: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(file)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = Math.floor(y * info.height) * info.width + Math.floor(x * info.width);
  return [...data.subarray(at * info.channels, at * info.channels + 3)];
}
const near = (seen: number[], wanted: number[], margin = 12) =>
  seen.forEach((value, index) => expect(Math.abs(value - wanted[index])).toBeLessThan(margin));

describe('the preview of a TIFF', () => {
  let dir: string;
  let file: string;
  const save = (tiff: Sharp) => tiff.toFile(file);
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-tiff-'));
    file = path.join(dir, 'scan.tif');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('is a WebP of at most 2048 pixels, and the TIFF itself stays as it was', async () => {
    await save(image(3000, 1500).tiff({ compression: 'lzw' }));
    const original = await readFile(file);
    const preview = await ensureMediaPreview(file, 'image/tiff');
    expect(await sharp(preview!).metadata()).toMatchObject({
      format: 'webp',
      width: 2048,
      height: 1024,
    });
    near(await colour(preview!, 0.1, 0.5), RED);
    near(await colour(preview!, 0.9, 0.5), BLUE);
    expect((await readFile(file)).equals(original)).toBe(true);
  });

  it('is made for a TIFF that already had its thumbnail, once', async () => {
    await save(image(300, 200).tiff());
    await generateMediaPreview(file, 'image/tiff');
    const thumbnail = await ensureMediaThumbnail(file, 'image/tiff');
    const before = await readFile(thumbnail!);
    const [first, second] = await Promise.all([
      ensureMediaPreview(file, 'image/tiff'),
      ensureMediaPreview(file, 'image/tiff'),
    ]);
    expect(second).toBe(first);
    expect(await sharp(first!).metadata()).toMatchObject({ width: 300, height: 200 });
    const { mtimeMs } = await stat(first!);
    await ensureMediaPreview(file, 'image/tiff');
    expect((await stat(first!)).mtimeMs).toBe(mtimeMs);
    expect((await readFile(thumbnail!)).equals(before)).toBe(true);
  });

  it('stands upright when the TIFF is stored sideways', async () => {
    await save(image(300, 200).withMetadata({ orientation: 6 }).tiff());
    const preview = await ensureMediaPreview(file, 'image/tiff');
    expect(await sharp(preview!).metadata()).toMatchObject({ width: 200, height: 300 });
    near(await colour(preview!, 0.5, 0.1), RED);
    near(await colour(preview!, 0.5, 0.9), BLUE);
  });

  it('shows the first of several pages', async () => {
    const pages = Buffer.concat([picture(100, 80), picture(100, 80, [BLUE, RED])]);
    const raw = { width: 100, height: 160, channels: 3, pageHeight: 80 } as const;
    await save(sharp(pages, { raw }).tiff());
    expect((await sharp(file).metadata()).pages).toBe(2);
    const preview = await ensureMediaPreview(file, 'image/tiff');
    expect(await sharp(preview!).metadata()).toMatchObject({ width: 100, height: 80 });
    near(await colour(preview!, 0.1, 0.5), RED);
  });

  it('keeps the colours of a CMYK scan, and what is see-through', async () => {
    await save(image(300, 200).toColourspace('cmyk').tiff());
    expect((await sharp(file).metadata()).space).toBe('cmyk');
    near(await colour((await ensureMediaPreview(file, 'image/tiff'))!, 0.1, 0.5), RED, 40);

    file = path.join(dir, 'logo.tif');
    await save(image(300, 200).ensureAlpha(0.5).tiff({ compression: 'lzw' }));
    const preview = await ensureMediaPreview(file, 'image/tiff');
    expect((await sharp(preview!).metadata()).hasAlpha).toBe(true);
  });

  it('is refused for a damaged TIFF, and nothing half-made is ever shown', async () => {
    await save(image(3000, 1500).tiff({ compression: 'none' }));
    await truncate(file, 1_000_000);
    await expect(ensureMediaPreview(file, 'image/tiff')).resolves.toBeNull();
    await expect(ensureMediaPreview(file, 'image/tiff')).resolves.toBeNull();
    expect((await stat(file)).size).toBe(1_000_000);
  });

  it('is not made for a camera file kept as a plain one', async () => {
    file = path.join(dir, 'DSC0663.NEF');
    await writeFile(file, 'II*\0');
    await expect(ensureMediaPreview(file, 'application/octet-stream')).resolves.toBeNull();
  });
});

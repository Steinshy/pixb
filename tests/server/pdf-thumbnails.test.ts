import { mkdtemp, readFile, rm, stat, truncate, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/server/storageStatus', () => ({ assertStorageCapacity: vi.fn() }));

import { renderPdfPage } from '@/lib/server/medias/pdfPage';
import {
  ensureMediaThumbnail,
  generateMediaPreview,
  getMediaThumbnailPath,
} from '@/lib/server/medias/storage';

const PDF = 'application/pdf';
const SIZE = { width: 440, maxHeight: 4000 };

/** One page: red in its top half, blue in the bottom half. */
function pdf(width: number, height: number, trailer = '') {
  const half = height / 2;
  const drawing = `1 0 0 rg 0 ${half} ${width} ${half} re f 0 0 1 rg 0 0 ${width} ${half} re f`;
  return `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]/Contents 4 0 R>>endobj
4 0 obj<</Length ${drawing.length}>>stream
${drawing}
endstream endobj
trailer<</Root 1 0 R${trailer}>>
%%EOF`;
}

// The real worker and the real PDF engine.
describe('PDF thumbnails', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-pdf-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const save = async (name: string, content: string) => {
    const file = path.join(dir, name);
    await writeFile(file, content);
    return file;
  };

  it.each([
    ['A4', 595, 842, 566],
    ['US Letter', 612, 792, 566],
    ['a long receipt', 200, 1600, 566],
    // Slides are shown whole instead of cut to an upright page.
    ['slides', 960, 540, 225],
  ])('draws the first page of %s, top first', async (name, width, height, shown) => {
    const file = await save(`${name}.pdf`, pdf(width, height));
    await generateMediaPreview(file, PDF);
    const thumbnail = getMediaThumbnailPath(file);
    const { data, info } = await sharp(await readFile(thumbnail))
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 400, channels: 3 });
    expect(Math.abs(info.height - shown)).toBeLessThanOrEqual(1);
    const top = (10 * 400 + 200) * 3;
    expect(data[top]).toBeGreaterThan(200);
    expect(data[top + 2]).toBeLessThan(60);
  });

  it('draws a PDF from before this existed when its tile is first shown', async () => {
    const file = await save('old.pdf', pdf(595, 842));
    const [one, two] = await Promise.all([
      ensureMediaThumbnail(file, PDF),
      ensureMediaThumbnail(file, PDF),
    ]);
    expect(one).toBe(getMediaThumbnailPath(file));
    expect(two).toBe(one);
  });

  it.each([
    ['damaged', '%PDF-1.4\nnothing useful'],
    ['empty', ''],
    ['locked', pdf(595, 842, '/Encrypt<</Filter/Standard/V 1/R 2/O(x)/U(x)/P -4>>/ID[(a)(a)]')],
  ])('remembers that a %s PDF has no page to show', async (name, content) => {
    const file = await save(`${name}.pdf`, content);
    await expect(ensureMediaThumbnail(file, PDF)).resolves.toBeNull();
    const { mtimeMs, size } = await stat(getMediaThumbnailPath(file));
    expect(size).toBe(0);
    await expect(ensureMediaThumbnail(file, PDF)).resolves.toBeNull();
    expect((await stat(getMediaThumbnailPath(file))).mtimeMs).toBe(mtimeMs);
  });

  it('gives up on a PDF that is too big or too slow', async () => {
    const big = await save('big.pdf', pdf(595, 842));
    await truncate(big, 50 * 1024 * 1024 + 1);
    await expect(renderPdfPage(big, SIZE)).resolves.toBeNull();
    const slow = await save('slow.pdf', pdf(595, 842));
    await expect(renderPdfPage(slow, SIZE, 0)).resolves.toBeNull();
  });

  it('does not blame the PDF when the file cannot be read, so it is tried again', async () => {
    const missing = path.join(dir, 'missing.pdf');
    await expect(ensureMediaThumbnail(missing, PDF)).rejects.toThrow('ENOENT');
    await expect(stat(getMediaThumbnailPath(missing))).rejects.toThrow('ENOENT');
    // A folder has a size but can't be read: the failure comes from inside the worker.
    await expect(renderPdfPage(dir, SIZE)).rejects.toThrow('EISDIR');
  });
});

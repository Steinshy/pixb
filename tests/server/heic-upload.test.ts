import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { validateMagicBytes } from '@/lib/server/medias/storage';
import { mediaUrlExtension } from '@/lib/server/medias/urls';
import { AVATAR_IMAGE_TYPES } from '@/lib/utils/avatar';
import { IMAGE_TYPES, resolveUploadMimeType } from '@/lib/utils/mimeTypes';

// Minimal ISO-BMFF `ftyp` box, enough for the real file-type magic-byte detection.
function ftyp(major: string, compatible: string[]): Buffer {
  const brands = [major, '\0\0\0\0', ...compatible].join('');
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + brands.length);
  return Buffer.concat([size, Buffer.from(`ftyp${brands}`, 'latin1'), Buffer.alloc(64)]);
}

describe('HEIC/HEIF uploads without a browser MIME type', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-heic-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each([
    ['IMG_0001.HEIC', '', ftyp('heic', ['mif1', 'heic']), 'image/heic'],
    ['IMG_0002.heic', 'application/octet-stream', ftyp('heic', ['mif1', 'heic']), 'image/heic'],
    ['samsung.heif', undefined, ftyp('mif1', ['mif1', 'heic']), 'image/heif'],
    ['camera.hif', '', ftyp('mif1', ['mif1', 'heic']), 'image/heif'],
  ])('accepts %s declared as %j', async (name, declared, bytes, expected) => {
    const mime = resolveUploadMimeType(name, declared);
    expect(mime).toBe(expected);
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    await expect(validateMagicBytes(file, mime)).resolves.toBe(mime);
    expect(IMAGE_TYPES).toContain(mime);
  });

  it('keeps HEIC bytes with no known type as a plain file', async () => {
    const file = path.join(dir, 'unknown.bin');
    await writeFile(file, ftyp('heic', ['mif1', 'heic']));
    await expect(validateMagicBytes(file, 'application/octet-stream')).resolves.toBe(
      'application/octet-stream',
    );
  });

  it('serves HEIC URLs with their own extension', () => {
    expect(mediaUrlExtension('photo', 'image/heic')).toBe('.heic');
    expect(mediaUrlExtension('photo', 'image/heif')).toBe('.heif');
  });

  it('keeps HEIC out of the avatar picker, which the browser cropper cannot decode', () => {
    expect(AVATAR_IMAGE_TYPES).not.toContain('image/heic');
    expect(AVATAR_IMAGE_TYPES).not.toContain('image/heif');
    expect(AVATAR_IMAGE_TYPES).not.toContain('image/svg+xml');
    expect(AVATAR_IMAGE_TYPES).toEqual(expect.arrayContaining(['image/jpeg', 'image/png']));
  });
});

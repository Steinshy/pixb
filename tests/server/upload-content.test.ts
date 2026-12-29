import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MagicByteError, validateMagicBytes } from '@/lib/server/medias/storage';
import { resolveUploadMimeType } from '@/lib/utils/mimeTypes';

// Real file-type detection on the starts of files that real uploads were refused for.
const tiff = Buffer.concat([Buffer.from('II*\0\x08\0\0\0', 'latin1'), Buffer.alloc(64)]);
// Minimal ISO-BMFF `ftyp` box.
function ftyp(major: string, compatible: string[]): Buffer {
  const brands = [major, '\0\0\0\0', ...compatible].join('');
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + brands.length);
  return Buffer.concat([size, Buffer.from(`ftyp${brands}`, 'latin1'), Buffer.alloc(64)]);
}
const avif = ftyp('avif', ['avif', 'mif1', 'miaf']);
const bmp = Buffer.concat([Buffer.from('BM', 'latin1'), Buffer.alloc(64)]);
const png = Buffer.concat([
  Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR', 'latin1'),
  Buffer.alloc(64),
]);
const zip = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(64)]);
const webm = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84]),
  Buffer.from('webm', 'latin1'),
  Buffer.alloc(64),
]);
const svgProlog =
  '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>';

describe('upload content checks', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-content-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const check = async (name: string, bytes: Buffer | string, declared = '') => {
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    return validateMagicBytes(file, resolveUploadMimeType(name, declared));
  };

  it.each([
    ['DSC0663.NEF', tiff],
    ['photo.jpg.exe', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)])],
  ])('keeps %s, which the browser gave no type, as a plain file', async (name, bytes) => {
    expect(resolveUploadMimeType(name, '')).toBe('application/octet-stream');
    await expect(check(name, bytes)).resolves.toBe('application/octet-stream');
  });

  it.each([
    ['IMG_2682.jpg', ftyp('heic', ['mif1', 'heic']), 'image/heic'],
    ['png-named-as.jpg', png, 'image/png'],
    // What Google Photos gives back for an SVG.
    ['drawing-from-google.svg', png, 'image/png'],
  ])(
    'stores %s, a picture under another image extension, as what it is',
    async (name, bytes, real) => {
      await expect(check(name, bytes)).resolves.toBe(real);
    },
  );

  it.each([
    ['photo.avif', avif, 'image/avif'],
    ['scan.tif', tiff, 'image/tiff'],
    ['drawing.bmp', bmp, 'image/bmp'],
    ['SCAN.TIFF', tiff, 'image/tiff'],
  ])('knows %s by its name when no type comes with it', async (name, bytes, type) => {
    await expect(check(name, bytes)).resolves.toBe(type);
  });

  it('keeps the declared type when a video is in a sibling container', async () => {
    await expect(check('clip.mov', ftyp('isom', ['isom', 'mp41']))).resolves.toBe(
      'video/quicktime',
    );
  });

  it('accepts a WebM recording with sound only, whose header reads as video', async () => {
    await expect(check('voice.weba', webm, 'audio/webm')).resolves.toBe('audio/webm');
  });

  it('still refuses WebM bytes declared as another kind of audio', async () => {
    await expect(check('fake.mp3', webm, 'audio/mpeg')).rejects.toBeInstanceOf(MagicByteError);
  });

  it('accepts an SVG that opens with an XML declaration, as Inkscape and Illustrator write it', async () => {
    await expect(check('drawing.svg', svgProlog)).resolves.toBe('image/svg+xml');
  });

  it('still refuses binary content named as an SVG', async () => {
    await expect(check('fake.svg', zip)).rejects.toBeInstanceOf(MagicByteError);
  });

  it.each([
    ['little-endian', Buffer.from([0xff, 0xfe, ...Buffer.from('hello', 'utf16le')])],
    ['big-endian', Buffer.from([0xfe, 0xff, 0, 0x68, 0, 0x69])],
  ])('accepts %s UTF-16 text, which is half zero bytes', async (_, bytes) => {
    await expect(check('notes.txt', bytes)).resolves.toBe('text/plain');
  });

  it.each(['', 'text/markdown'])(
    'tells notes from a Mega Drive game, both named .md, when sent as "%s"',
    async (declared) => {
      const game = Buffer.concat([Buffer.alloc(256), Buffer.from('SEGA MEGA DRIVE ')]);
      await expect(check('notes.md', '# Trip notes\n', declared)).resolves.toBe('text/markdown');
      await expect(check('game.md', game, declared)).resolves.toBe('application/x-genesis-rom');
    },
  );

  it('still refuses binary content declared as text', async () => {
    await expect(check('notes.txt', zip)).rejects.toThrow('binary content');
  });

  it('still refuses content that contradicts a declared type', async () => {
    await expect(check('zip-named-as.jpg', zip)).rejects.toThrow(
      'File content (application/zip) does not match declared type (image/jpeg)',
    );
  });
});

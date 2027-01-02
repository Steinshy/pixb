import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { validateMagicBytes } from '@/lib/server/medias/storage';
import { resolveUploadMimeType } from '@/lib/utils/mimeTypes';

// Real container headers, enough for the file-type magic-byte detection uploads go through.
const matroska = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x8b, 0x42, 0x82, 0x88]),
  Buffer.from('matroska', 'latin1'),
  Buffer.alloc(64),
]);
const avi = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from('AVI LIST', 'latin1'),
  Buffer.alloc(64),
]);
const threeGp = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftyp3gp4\0\0\0\0isom3gp4', 'latin1'),
  Buffer.alloc(64),
]);

describe('video uploads a browser sends without a type', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-video-types-'));
  });
  afterAll(async () => {
    if (!path.basename(dir).startsWith('pixb-video-types-')) throw new Error('Unsafe cleanup');
    await rm(dir, { recursive: true, force: true });
  });

  // Windows browsers leave the type of these empty, which used to fail the upload with a 422.
  it.each([
    ['holiday.mkv', '', matroska, 'video/x-matroska'],
    ['holiday.MKV', 'application/octet-stream', matroska, 'video/x-matroska'],
    ['camera.avi', '', avi, 'video/x-msvideo'],
    ['old-phone.3gp', undefined, threeGp, 'video/3gpp'],
  ])('accepts %s declared as %j', async (name, declared, bytes, expected) => {
    const mime = resolveUploadMimeType(name, declared);
    expect(mime).toBe(expected);
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    await expect(validateMagicBytes(file, mime)).resolves.toBe(mime);
  });

  it.each([
    ['clip.m4v', 'video/mp4'],
    ['camcorder.MTS', 'video/mp2t'],
    ['camcorder.m2ts', 'video/mp2t'],
    ['old.wmv', 'video/x-ms-wmv'],
    ['old.flv', 'video/x-flv'],
    ['dvd.mpg', 'video/mpeg'],
    ['voice.m4a', 'audio/mp4'],
    ['song.flac', 'audio/flac'],
    ['song.ogg', 'audio/ogg'],
    ['voice.opus', 'audio/ogg'],
    ['song.aac', 'audio/aac'],
  ])('knows %s as %s', (name, expected) => {
    expect(resolveUploadMimeType(name, '')).toBe(expected);
  });

  it('keeps .ts files unguessed: TypeScript as often as a transport stream', () => {
    expect(resolveUploadMimeType('index.ts', '')).toBe('application/octet-stream');
  });

  it('still prefers a type the browser did send', () => {
    expect(resolveUploadMimeType('holiday.mkv', 'video/webm')).toBe('video/webm');
  });

  it('still rejects Matroska bytes declared as something else entirely', async () => {
    const file = path.join(dir, 'fake.png');
    await writeFile(file, matroska);
    await expect(validateMagicBytes(file, 'image/png')).rejects.toThrow('does not match');
  });
});

describe('the type a file is saved with', () => {
  it.each([
    ['IMAGE/SVG+XML', 'image/svg+xml'],
    ['image/svg+xml;x=1', 'image/svg+xml'],
    [' audio/webm; codecs=opus ', 'audio/webm'],
    ['text/plain; charset=utf-8', 'text/plain'],
  ])('keeps %j as the bare %s', (declared, expected) => {
    expect(resolveUploadMimeType('file.bin', declared)).toBe(expected);
  });

  it.each(['video', 'image/ png', 'a/b/c', '/png', 'image/<x>'])(
    'treats %j as no type at all',
    (declared) => {
      expect(resolveUploadMimeType('file.unknown', declared)).toBe('application/octet-stream');
      expect(resolveUploadMimeType('song.flac', declared)).toBe('audio/flac');
    },
  );
});

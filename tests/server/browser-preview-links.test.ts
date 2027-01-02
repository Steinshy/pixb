import type { Media } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { mediaEmbed } from '@/lib/server/mediaEmbed';
import { hasBrowserPreview, libraryFile } from '@/lib/server/serializers/library';

function media(mime: string, filename: string): Media {
  return {
    id: 7n,
    uid: 'abc',
    user_id: 1n,
    filename,
    mime_type: mime,
    size: 10n,
    file_data: '/storage/x',
    is_shared: false,
    is_favorite: false,
    created_at: new Date('2026-12-21T00:00:00Z'),
    timeline_at: new Date('2026-12-21T00:00:00Z'),
  } as unknown as Media;
}

describe('file sizes in the API', () => {
  it('gives a photo its shown size, and nothing when unknown or not a picture', () => {
    const photo = { ...media('image/heic', 'IMG_0001.HEIC'), width: 3024, height: 4032 };
    expect(libraryFile(photo as Media).dimensions).toEqual({ width: 3024, height: 4032 });
    expect(libraryFile(media('image/jpeg', 'a.jpg')).dimensions).toBeNull();
    const note = { ...media('text/plain', 'a.txt'), width: null, height: null };
    expect(libraryFile(note as Media).dimensions).toBeNull();
  });
});

describe('browser previews for images browsers cannot display', () => {
  it.each([
    ['image/heic', true],
    ['image/heif', true],
    ['image/tiff', true],
    ['application/octet-stream', false],
    ['application/pdf', true],
    ['text/plain', true],
    ['text/html', true],
    ['application/json', true],
    ['application/xml', true],
    ['image/svg+xml', false],
    ['image/jpeg', false],
    ['image/avif', false],
    ['video/quicktime', true],
    ['video/mp4', true],
    ['audio/mpeg', false],
  ])('%s has a preview: %s', (mime, expected) => {
    expect(hasBrowserPreview(mime)).toBe(expected);
  });

  it('links a HEIC photo to its preview while download and raw stay the original', () => {
    const file = libraryFile(media('image/heic', 'IMG_0001.HEIC'));
    expect(file.kind).toBe('image');
    expect(file.links.preview).toBe('/preview/abc');
    expect(file.links.thumbnail).toBe('/thumb/abc');
    expect(file.links.original).toBe('/raw/abc.heic');
    expect(file.links.download).toBe('/dl/abc.heic');
    expect(libraryFile(media('image/jpeg', 'a.jpg')).links.preview).toBeNull();
  });

  it('shows a TIFF by its preview everywhere, and downloads the TIFF', () => {
    const file = libraryFile(media('image/tiff', 'scan.tif'));
    expect(file.kind).toBe('image');
    expect(file.links.preview).toBe('/preview/abc');
    expect(file.links.download).toBe('/dl/abc.tif');
    expect(mediaEmbed(file).openGraph.images).toEqual([
      { url: '/preview/abc', type: 'image/webp', alt: 'scan.tif' },
    ]);
  });

  it('embeds the WebP preview for HEIC and the original for other pictures', () => {
    const heic = libraryFile(media('image/heic', 'IMG_0001.HEIC'));
    expect(mediaEmbed(heic, 'https://pixb.example').openGraph.images).toEqual([
      { url: 'https://pixb.example/preview/abc', type: 'image/webp', alt: 'IMG_0001.HEIC' },
    ]);
    const png = libraryFile(media('image/png', 'a.png'));
    expect(mediaEmbed(png, 'https://pixb.example').openGraph.images).toEqual([
      { url: 'https://pixb.example/raw/abc.png', type: 'image/png', alt: 'a.png' },
    ]);
  });
});

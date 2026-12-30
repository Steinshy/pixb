import type { Metadata } from 'next';
import type { FileKind } from '@/types/library';

type EmbedFile = {
  name: string;
  mime: string;
  kind: FileKind;
  links: { original: string; poster: string | null; preview: string | null };
};

// What a chat app embeds for a pasted link: the picture itself (originals, so animations play;
// the WebP preview for HEIC and TIFF, which chat apps can't show), a video with its poster frame,
// or the audio. Crawlers need absolute URLs.
export function mediaEmbed(file: EmbedFile, base = '') {
  const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${base}${url}`);
  const images =
    file.kind === 'image' && file.links.preview
      ? [{ url: absolute(file.links.preview), type: 'image/webp', alt: file.name }]
      : file.kind === 'image'
        ? [{ url: absolute(file.links.original), type: file.mime, alt: file.name }]
        : file.kind === 'video' && file.links.poster
          ? [{ url: absolute(file.links.poster), type: 'image/webp', alt: file.name }]
          : [];
  return {
    openGraph: {
      type: file.kind === 'video' ? 'video.other' : 'website',
      images,
      ...(file.kind === 'video' && {
        videos: [{ url: absolute(file.links.original), type: file.mime }],
      }),
      ...(file.kind === 'audio' && {
        audio: [{ url: absolute(file.links.original), type: file.mime }],
      }),
    },
    twitter: { card: images.length ? 'summary_large_image' : 'summary', images },
  } satisfies Pick<Metadata, 'openGraph' | 'twitter'>;
}

// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import { MediaCard } from '@/components/shelf/MediaCard';
import { CollectionCover } from '@/components/shelf/CollectionCover';
import type { FileKind, MediaDisplayFile } from '@/types/library';

afterEach(cleanup);

function card(name: string, kind: FileKind, thumbnail: string | null = null) {
  const file: MediaDisplayFile = {
    id: '1',
    name,
    kind,
    mime: 'x/y',
    size: '1',
    createdAt: '2026-01-01',
    links: {
      live: null,
      original: '/raw/1',
      download: '/dl/1',
      thumbnail,
      poster: null,
      preview: null,
    },
  };
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <MediaCard file={file} onOpen={() => {}} />
    </NextIntlClientProvider>,
  ).container;
}

it('shows music as a record, without repeating its type in letters or a second icon', () => {
  const container = card('Aria.ogg', 'audio');
  expect(container.querySelector('.file-art-record')).toBeInTheDocument();
  expect(container.querySelector('.file-art-paper')).not.toBeInTheDocument();
  expect(container.querySelector('.file-placeholder')).not.toHaveTextContent('OGG');
  expect(container.querySelector('.file-kind-indicator')).not.toBeInTheDocument();
  // Screen readers still hear what the drawing shows.
  expect(screen.getByRole('button')).toHaveAccessibleDescription(en.shelf.type_audio);
});

it.each([
  ['Sheet.pdf', 'document', 'PDF'],
  ['Photos.zip', 'other', 'ZIP'],
  ['Site.webmanifest', 'other', 'WEBMANIFES'],
] as const)('shows %s as a sheet of paper with its type', (name, kind, type) => {
  const container = card(name, kind);
  const text = container.querySelector('.file-art-paper text')!;
  expect(text).toHaveTextContent(type);
  // Short types keep one size; longer ones shrink to stay on the page.
  expect(Number(text.getAttribute('font-size'))).toBeLessThanOrEqual(type.length > 6 ? 13 : 20);
  expect(container.querySelector('.file-kind-indicator')).not.toBeInTheDocument();
});

it('keeps the small icon on videos, whose picture could pass for a photo', () => {
  expect(card('Clip.mp4', 'video', '/thumb/1').querySelector('.file-kind-indicator')).toBeVisible();
  cleanup();
  expect(card('Photo.jpg', 'image', '/thumb/1').querySelector('.file-kind-indicator')).toBeNull();
});

it('uses the same drawings in a collection cover, with writing where no type is known', () => {
  const { container } = render(
    <CollectionCover
      previews={[
        { id: '1', kind: 'audio', thumbnail: null },
        { id: '2', kind: 'document', thumbnail: null },
        { id: '3', kind: 'image', thumbnail: null },
      ]}
    />,
  );
  expect(container.querySelector('.file-art-record')).toBeInTheDocument();
  expect(container.querySelector('.file-art-paper .file-art-writing')).toBeInTheDocument();
  expect(container.querySelectorAll('.collection-cover-photo > .file-art')).toHaveLength(2);
});

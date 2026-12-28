import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';

import messages from '@/messages/en.json';

const state = vi.hoisted(() => ({ access: vi.fn() }));
vi.mock('@/lib/server/collectionShares', () => ({
  getPublicCollectionAccess: state.access,
  collectionUnlockCookieName: (uid: string) => `unlock-${uid}`,
}));
vi.mock('@/components/shelf/RecipientCollection', () => ({ RecipientCollection: () => null }));
vi.mock('@/components/shelf/RecipientGate', () => ({
  RecipientGate: () => null,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('@/lib/server/appUrl', () => ({
  getAppUrlFromHeaders: async () => 'https://pixb.example',
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: keyof typeof messages.shelf) => messages.shelf[key],
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

import SharedCollectionPage, { generateMetadata } from '@/app/(recipient)/c/[uid]/page';

const uid = 'abcdefghijklmnopqrstuv';
const file = (kind: 'image' | 'video' | 'audio', mime: string, poster: string | null = null) => ({
  id: '1',
  name: 'Lake',
  mime,
  size: '10',
  createdAt: '2026-01-01T00:00:00.000Z',
  kind,
  links: {
    original: `/c/${uid}/raw/media`,
    download: null,
    thumbnail: `/c/${uid}/thumb/media`,
    poster,
    preview: null,
  },
});
const available = (preview: ReturnType<typeof file> | null, description: string | null = null) =>
  state.access.mockResolvedValue({
    state: 'available',
    collection: {
      uid,
      name: 'Quiet trip',
      count: 1,
      nextCursor: null,
      hasMore: false,
      allowDownload: false,
      description,
      cover: null,
      preview,
      files: [],
    },
  });
const metadataFor = () => generateMetadata({ params: Promise.resolve({ uid }) });

it('embeds the collection picture at an absolute address, like a pasted file link', async () => {
  available(file('image', 'image/jpeg'), 'Bring a warm coat.');
  const image = { url: `https://pixb.example/c/${uid}/raw/media`, type: 'image/jpeg', alt: 'Lake' };
  const metadata = await metadataFor();
  expect(metadata).toMatchObject({
    title: 'Quiet trip',
    description: 'Bring a warm coat.',
    referrer: 'no-referrer',
    openGraph: {
      type: 'website',
      title: 'Quiet trip',
      description: 'Bring a warm coat.',
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: 'Quiet trip', images: [image] },
  });
  expect(metadata.openGraph).not.toHaveProperty('videos');
});

it('embeds a playable video with its poster', async () => {
  available(file('video', 'video/mp4', `/c/${uid}/cover/media`));
  const metadata = await metadataFor();
  expect(metadata.openGraph).toMatchObject({
    type: 'video.other',
    title: 'Quiet trip',
    images: [{ url: `https://pixb.example/c/${uid}/cover/media`, type: 'image/webp' }],
    videos: [{ url: `https://pixb.example/c/${uid}/raw/media`, type: 'video/mp4' }],
  });
  expect(metadata).not.toHaveProperty('description');
  expect(metadata.twitter).toMatchObject({ card: 'summary_large_image' });
});

it('keeps a video without a poster playable and uses a small card', async () => {
  available(file('video', 'video/webm'));
  const metadata = await metadataFor();
  expect(metadata.openGraph).toMatchObject({
    images: [],
    videos: [{ url: `https://pixb.example/c/${uid}/raw/media` }],
  });
  expect(metadata.twitter).toMatchObject({ card: 'summary' });
});

it('uses a text card when the collection has no picture or video', async () => {
  available(null);
  const metadata = await metadataFor();
  expect(metadata.openGraph).toEqual({ type: 'website', title: 'Quiet trip' });
  expect(metadata.twitter).toEqual({ card: 'summary', title: 'Quiet trip' });
});

it('returns not found without metadata for revoked links', async () => {
  state.access.mockResolvedValue(null);
  await expect(
    generateMetadata({ params: Promise.resolve({ uid: 'revoked123456789012345' }) }),
  ).rejects.toThrow('NEXT_NOT_FOUND');
});

it.each([
  ['passwordRequired', messages.shelf.collectionProtectedTitle],
  ['expired', messages.shelf.collectionExpiredTitle],
] as const)('uses generic metadata for the %s state', async (accessState, title) => {
  state.access.mockResolvedValue({ state: accessState });
  const metadata = await generateMetadata({
    params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
  });
  expect(metadata).toMatchObject({
    title,
    robots: { index: false, follow: false },
    openGraph: { title },
    twitter: { card: 'summary', title },
  });
  expect(JSON.stringify(metadata)).not.toContain('Quiet trip');
  expect(JSON.stringify(metadata)).not.toContain('/raw/');
});

it('opens the collection, or asks for what is missing', async () => {
  const { RecipientCollection } = await import('@/components/shelf/RecipientCollection');
  const { RecipientGate } = await import('@/components/shelf/RecipientGate');
  const page = async () =>
    (await SharedCollectionPage({ params: Promise.resolve({ uid }) })) as ReactElement;
  available(null);
  expect(await page()).toMatchObject({
    type: RecipientCollection,
    props: { collection: { name: 'Quiet trip' } },
  });
  state.access.mockResolvedValue({ state: 'passwordRequired' });
  expect(await page()).toMatchObject({
    type: RecipientGate,
    props: { kind: 'collection', state: 'passwordRequired', uid },
  });
});

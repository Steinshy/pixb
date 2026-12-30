import { existsSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  findFirst: vi.fn(),
  publicUrl: 'https://files.example.test',
  cookies: new Map<string, string>(),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: { media: { findFirst: state.findFirst } } }));
vi.mock('@/lib/server/instance', () => ({
  getInstanceSettings: async () => ({ publicUrl: state.publicUrl }),
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
  headers: async () => new Headers({ host: 'localhost:3001', 'x-forwarded-proto': 'http' }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/server/library', async () => import('@/lib/server/serializers/library'));
vi.mock('@/components/shelf/Recipient', () => ({ Recipient: () => null }));
vi.mock('@/components/shelf/RecipientGate', () => ({ RecipientGate: () => null }));

import SharedFilePage, { generateMetadata } from '@/app/(recipient)/s/[id]/page';
import { Recipient } from '@/components/shelf/Recipient';
import { RecipientGate } from '@/components/shelf/RecipientGate';
import { createUnlockToken } from '@/lib/server/shareUnlock';

const props = { params: Promise.resolve({ id: 'public-file' }) };
beforeEach(() => {
  state.publicUrl = 'https://files.example.test';
  state.cookies.clear();
  vi.stubEnv('JWT_SECRET', 'test-secret');
  state.findFirst.mockReset().mockResolvedValue({
    id: 1n,
    uid: 'public-file',
    filename: 'Holiday.jpg',
    mime_type: 'image/jpeg',
    size: 123n,
    created_at: new Date('2026-10-30T00:00:00Z'),
    timeline_at: new Date('2026-10-30T00:00:00Z'),
    is_shared: true,
    is_favorite: true,
  });
});

it('exposes the shared original in image cards with absolute public URLs', async () => {
  const metadata = await generateMetadata(props);
  expect(state.findFirst).toHaveBeenCalledWith({
    where: { uid: 'public-file', is_shared: true, deleted_at: null },
    include: expect.anything(),
  });
  expect(metadata.title).toBe('Holiday.jpg');
  expect(metadata.openGraph).toMatchObject({
    url: 'https://files.example.test/s/public-file.jpg',
    images: [
      {
        url: 'https://files.example.test/raw/public-file.jpg',
        type: 'image/jpeg',
        alt: 'Holiday.jpg',
      },
    ],
  });
  expect(metadata.twitter).toMatchObject({
    card: 'summary_large_image',
    images: [{ url: 'https://files.example.test/raw/public-file.jpg' }],
  });
});

it('keeps animated images pointed at the original rather than a static thumbnail', async () => {
  state.findFirst.mockResolvedValue({ ...(await state.findFirst()), mime_type: 'image/gif' });
  expect((await generateMetadata(props)).openGraph).toMatchObject({
    images: [{ url: 'https://files.example.test/raw/public-file.gif', type: 'image/gif' }],
  });
});

it('advertises a video stream and its poster instead of the branding card', async () => {
  state.findFirst.mockResolvedValue({ ...(await state.findFirst()), mime_type: 'video/mp4' });
  expect((await generateMetadata(props)).openGraph).toMatchObject({
    type: 'video.other',
    videos: [{ url: 'https://files.example.test/raw/public-file.mp4', type: 'video/mp4' }],
    images: [{ url: 'https://files.example.test/cover/public-file', type: 'image/webp' }],
  });
});

it('advertises audio and does not inherit an unrelated image for documents', async () => {
  const media = await state.findFirst();
  state.findFirst.mockResolvedValue({ ...media, mime_type: 'audio/mpeg' });
  expect((await generateMetadata(props)).openGraph).toMatchObject({
    audio: [{ url: 'https://files.example.test/raw/public-file.mp3', type: 'audio/mpeg' }],
    images: [],
  });
  state.findFirst.mockResolvedValue({ ...media, mime_type: 'application/pdf' });
  expect((await generateMetadata(props)).twitter).toMatchObject({ card: 'summary', images: [] });
});

it('uses the request origin when no public URL is configured', async () => {
  state.publicUrl = '';
  expect((await generateMetadata(props)).openGraph).toMatchObject({
    images: [{ url: 'http://localhost:3001/raw/public-file.jpg' }],
  });
});

it('returns not found without exposing metadata for private, revoked or missing links', async () => {
  state.findFirst.mockResolvedValue(null);
  await expect(generateMetadata(props)).rejects.toThrow('NEXT_NOT_FOUND');
  expect(state.findFirst).toHaveBeenCalledWith({
    where: { uid: 'public-file', is_shared: true, deleted_at: null },
    include: expect.anything(),
  });
});

it('resolves an extension-bearing share link to the same public-only record', async () => {
  await generateMetadata({ params: Promise.resolve({ id: 'public-file.jpg' }) });
  expect(state.findFirst).toHaveBeenCalledWith({
    where: { uid: 'public-file', is_shared: true, deleted_at: null },
    include: expect.anything(),
  });
});

it('rejects malformed share identifiers before querying files', async () => {
  await expect(
    generateMetadata({ params: Promise.resolve({ id: 'public-file.png.exe' }) }),
  ).rejects.toThrow('NEXT_NOT_FOUND');
  expect(state.findFirst).not.toHaveBeenCalled();
});

it('tells a visitor nothing about a protected file until the password is given', async () => {
  const media = await state.findFirst();
  state.findFirst.mockResolvedValue({ ...media, share_password_digest: 'digest' });
  const request = () => ({ params: Promise.resolve({ id: 'public-file.jpg' }) });
  const metadata = await generateMetadata(request());
  expect(metadata).toMatchObject({ title: 'fileProtectedTitle', robots: { index: false } });
  expect(JSON.stringify(metadata)).not.toMatch(/Holiday|raw|image/);
  const gate = await SharedFilePage(request());
  expect(gate.type).toBe(RecipientGate);
  expect(gate.props).toEqual({ kind: 'file', state: 'passwordRequired', uid: 'public-file' });

  state.cookies.set('pixb_file_unlock_public-file', createUnlockToken('public-file', 'digest'));
  const page = await SharedFilePage(request());
  expect(page.type).toBe(Recipient);
  expect(page.props.file).toMatchObject({ passwordProtected: false, expiresAt: null });
});

it('says a link has expired without naming the file', async () => {
  const media = await state.findFirst();
  state.findFirst.mockResolvedValue({ ...media, share_expires_at: new Date(1) });
  const metadata = await generateMetadata({ params: Promise.resolve({ id: 'public-file' }) });
  expect(metadata.title).toBe('fileExpiredTitle');
  expect(JSON.stringify(metadata)).not.toContain('Holiday');
  const gate = await SharedFilePage({ params: Promise.resolve({ id: 'public-file' }) });
  expect(gate.props).toMatchObject({ kind: 'file', state: 'expired' });
});

it('keeps loading boundaries off the share route so missing links return HTTP 404', () => {
  // A loading.tsx above the page starts streaming first, and notFound() then keeps status 200.
  const segments = ['app', '(recipient)', 's', '[id]'];
  const boundaries = segments
    .map((_, i) => path.join(process.cwd(), ...segments.slice(0, i + 1), 'loading.tsx'))
    .filter((file) => existsSync(file));
  expect(boundaries).toEqual([]);
});

it('renders the shared file without the owner’s favorite or collections', async () => {
  const page = await SharedFilePage(props);
  expect(page.type).toBe(Recipient);
  expect(page.props.file).toMatchObject({ name: 'Holiday.jpg', favorite: false, collections: [] });
});

it('returns not found for a file that is not shared', async () => {
  state.findFirst.mockResolvedValue(null);
  await expect(SharedFilePage({ params: Promise.resolve({ id: 'private-file' }) })).rejects.toThrow(
    'NEXT_NOT_FOUND',
  );
});

it('renders the shared file without the owner’s favorite or collections', async () => {
  const page = await SharedFilePage(props);
  expect(page.type).toBe(Recipient);
  expect(page.props.file).toMatchObject({ name: 'Holiday.jpg', favorite: false, collections: [] });
});

it('returns not found for a file that is not shared', async () => {
  state.findFirst.mockResolvedValue(null);
  await expect(SharedFilePage({ params: Promise.resolve({ id: 'private-file' }) })).rejects.toThrow(
    'NEXT_NOT_FOUND',
  );
});

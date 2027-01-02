import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  auth: vi.fn(),
  summary: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  revoke: vi.fn(),
  publicAccess: vi.fn(),
  serve: vi.fn(),
  canAccess: vi.fn(),
  unlock: vi.fn(),
  rateAllowed: vi.fn(),
}));

vi.mock('@/lib/server/library', () => {
  class LibraryError extends Error {
    constructor(
      public code: string,
      public status: number,
    ) {
      super(code);
    }
  }
  return {
    LibraryError,
    libraryAuth: state.auth,
    libraryId: (value: string) => BigInt(value),
    collectionSummary: state.summary,
  };
});
vi.mock('@/lib/server/appUrl', () => ({ getAppUrl: async () => 'https://pixb.test' }));
vi.mock('@/lib/server/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/lib/server/collectionShares', () => ({
  createCollectionShare: state.create,
  updateCollectionShare: state.update,
  revokeCollectionShare: state.revoke,
  getPublicCollectionAccess: state.publicAccess,
  canAccessCollectionMedia: state.canAccess,
  collectionUnlockTokenFromRequest: () => 'cookie-token',
  collectionUnlockCookieName: (uid: string) => `unlock-${uid}`,
  unlockCollection: state.unlock,
}));
vi.mock('@/lib/server/fileProxy', () => ({ serveFile: state.serve }));
vi.mock('@/lib/server/rateLimit', () => ({
  checkRateLimit: state.rateAllowed,
  getClientIp: () => '127.0.0.1',
  rateLimitResponse: () => new Response('{}', { status: 429 }),
}));

import { DELETE, PATCH, POST } from '@/app/api/v1/collections/[id]/share/route';
import { GET as items } from '@/app/(recipient)/c/[uid]/items/route';
import { POST as unlock } from '@/app/(recipient)/c/[uid]/unlock/route';
import { logger } from '@/lib/server/logger';
import { collectionFileRoute } from '@/lib/server/collectionFileRoute';

const context = { params: Promise.resolve({ id: '3' }) };
const collection = {
  id: '3',
  name: 'Trips',
  description: null,
  count: 2,
  cover: null,
  previews: [],
  shared: true,
  shareUrl: '/c/abcdefghijklmnopqrstuv',
  allowDownload: true,
  passwordProtected: false,
  expiresAt: null,
  coverMediaId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  state.auth.mockResolvedValue({ id: 10n });
  state.summary.mockResolvedValue(collection);
  state.rateAllowed.mockReturnValue(true);
});

describe('owner collection share routes', () => {
  it('creates a link and returns its absolute address', async () => {
    const response = await POST(new Request('https://pixb.test/api', { method: 'POST' }), context);
    expect(state.auth).toHaveBeenCalledWith(expect.any(Request), 'write');
    expect(state.create).toHaveBeenCalledWith(10n, 3n);
    expect(await response.json()).toEqual({
      collection,
      shareUrl: 'https://pixb.test/c/abcdefghijklmnopqrstuv',
    });
  });

  it('updates download permission without accepting malformed JSON', async () => {
    const response = await PATCH(
      new Request('https://pixb.test/api', {
        method: 'PATCH',
        body: JSON.stringify({ allowDownload: false }),
      }),
      context,
    );
    expect(response.status).toBe(200);
    expect(state.update).toHaveBeenCalledWith(10n, 3n, { allowDownload: false });
    const invalid = await PATCH(
      new Request('https://pixb.test/api', { method: 'PATCH', body: '{' }),
      context,
    );
    expect(invalid.status).toBe(422);
  });

  it('revokes idempotently and returns a private summary', async () => {
    state.summary.mockResolvedValue({ ...collection, shared: false, shareUrl: null });
    const response = await DELETE(
      new Request('https://pixb.test/api', { method: 'DELETE' }),
      context,
    );
    expect(state.revoke).toHaveBeenCalledWith(10n, 3n);
    expect(await response.json()).toMatchObject({ shareUrl: null, collection: { shared: false } });
  });
});

describe('public collection routes', () => {
  it('paginates public files without caching them', async () => {
    state.publicAccess.mockResolvedValue({
      state: 'available',
      collection: {
        files: [{ id: '1' }],
        count: 31,
        nextCursor: 'next',
        hasMore: true,
      },
    });
    const response = await items(new Request('https://pixb.test/c/share/items?cursor=current'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
    });
    expect(state.publicAccess).toHaveBeenCalledWith(
      'abcdefghijklmnopqrstuv',
      'current',
      'cookie-token',
    );
    expect(await response.json()).toEqual({
      files: [{ id: '1' }],
      count: 31,
      nextCursor: 'next',
      hasMore: true,
    });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('hides missing collections and invalid cursors', async () => {
    state.publicAccess.mockResolvedValue(null);
    expect(
      (
        await items(new Request('https://pixb.test/c/share/items?cursor=nope'), {
          params: Promise.resolve({ uid: 'bad' }),
        })
      ).status,
    ).toBe(404);
    expect(state.publicAccess).toHaveBeenCalledWith('bad', 'nope', 'cookie-token');
  });

  it('distinguishes locked and expired pagination without returning files', async () => {
    state.publicAccess.mockResolvedValueOnce({ state: 'passwordRequired' });
    const locked = await items(new Request('https://pixb.test/c/share/items'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
    });
    expect(locked.status).toBe(401);
    expect(await locked.json()).toEqual({ state: 'passwordRequired' });
    state.publicAccess.mockResolvedValueOnce({ state: 'expired' });
    const expired = await items(new Request('https://pixb.test/c/share/items'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
    });
    expect(expired.status).toBe(410);
    expect(await expired.json()).toEqual({ state: 'expired' });
  });

  it('passes exact share membership authorization into the file streamer', async () => {
    state.serve.mockImplementation(async ({ authorize }) => {
      expect(
        await authorize({ id: 1n, user_id: 10n, is_shared: false, mime_type: 'image/jpeg' }),
      ).toBe(true);
      return new Response('asset');
    });
    state.canAccess.mockResolvedValue(true);
    const handler = collectionFileRoute('original', true);
    const response = await handler(new Request('https://pixb.test'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv', id: 'media.jpg' }),
    });
    expect(await response.text()).toBe('asset');
    expect(state.canAccess).toHaveBeenCalledWith(
      'abcdefghijklmnopqrstuv',
      { id: 1n, user_id: 10n, is_shared: false, mime_type: 'image/jpeg' },
      true,
      'cookie-token',
    );
    expect(state.serve).toHaveBeenCalledWith(
      expect.objectContaining({ virtualPath: 'media.jpg', variant: 'original', download: true }),
    );
  });

  it.each([
    ['cover', () => import('@/app/(recipient)/c/[uid]/cover/[id]/route'), 'cover', false],
    ['dl', () => import('@/app/(recipient)/c/[uid]/dl/[id]/route'), 'original', true],
    ['live', () => import('@/app/(recipient)/c/[uid]/live/[id]/route'), 'live', false],
    ['preview', () => import('@/app/(recipient)/c/[uid]/preview/[id]/route'), 'preview', false],
    ['raw', () => import('@/app/(recipient)/c/[uid]/raw/[id]/route'), 'original', false],
    ['thumb', () => import('@/app/(recipient)/c/[uid]/thumb/[id]/route'), 'thumb', false],
  ])('answers /%s with its own kind of file', async (_, load, variant, download) => {
    state.serve.mockResolvedValue(new Response('asset'));
    const route = await load();
    const params = Promise.resolve({ uid: 'abcdefghijklmnopqrstuv', id: 'media' });
    for (const method of ['GET', 'HEAD'] as const) {
      await route[method](new Request('https://pixb.test', { method }), { params });
      expect(state.serve).toHaveBeenLastCalledWith(
        expect.objectContaining({ virtualPath: 'media', variant, download }),
      );
    }
  });

  it('hides why a shared file could not be sent', async () => {
    const error = new Error('EIO: /private/photo.jpg');
    state.serve.mockRejectedValue(error);
    const response = await collectionFileRoute('thumb')(new Request('https://pixb.test'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv', id: 'media' }),
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(logger.warn).toHaveBeenCalledWith({ error }, 'Shared collection file response failed');
  });

  it('requires download permission before raw non-previewable files can become attachments', async () => {
    state.serve.mockImplementation(async ({ authorize }) => {
      await authorize({
        id: 2n,
        user_id: 10n,
        is_shared: false,
        mime_type: 'application/zip',
      });
      return new Response('hidden');
    });
    state.canAccess.mockResolvedValue(false);
    await collectionFileRoute('original')(new Request('https://pixb.test'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv', id: 'archive.zip' }),
    });
    expect(state.canAccess).toHaveBeenCalledWith(
      'abcdefghijklmnopqrstuv',
      expect.objectContaining({ id: 2n }),
      true,
      'cookie-token',
    );
  });
});

describe('a shared file saved with an unusual type', () => {
  it('needs the download permission when its bare type is not shown in the gallery', async () => {
    state.serve.mockImplementation(async ({ authorize }) => {
      await authorize({ id: 2n, user_id: 10n, is_shared: false, mime_type: 'image/svg+xml;x=1' });
      return new Response('hidden');
    });
    await collectionFileRoute('original')(new Request('https://pixb.test'), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv', id: 'drawing.svg' }),
    });
    expect(state.canAccess).toHaveBeenCalledWith(
      'abcdefghijklmnopqrstuv',
      expect.objectContaining({ id: 2n }),
      true,
      'cookie-token',
    );
  });
});

describe('collection unlock route', () => {
  it('sets an HttpOnly collection-scoped cookie only after a valid password', async () => {
    state.unlock.mockResolvedValue({
      state: 'unlocked',
      token: 'signed-token',
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    const response = await unlock(
      new Request('https://pixb.test/c/abcdefghijklmnopqrstuv/unlock', {
        method: 'POST',
        body: JSON.stringify({ password: 'quiet-passphrase' }),
      }),
      { params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }) },
    );
    expect(response.status).toBe(200);
    expect(state.unlock).toHaveBeenCalledWith('abcdefghijklmnopqrstuv', 'quiet-passphrase');
    expect(response.headers.get('set-cookie')).toContain(
      'unlock-abcdefghijklmnopqrstuv=signed-token',
    );
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(response.headers.get('set-cookie')).toContain('SameSite=lax');
    expect(response.headers.get('set-cookie')).toContain('Path=/c/abcdefghijklmnopqrstuv');
  });

  it('treats an unreadable request as a missing password', async () => {
    state.unlock.mockResolvedValue({ state: 'invalid' });
    const response = await unlock(
      new Request('https://pixb.test/c/abcdefghijklmnopqrstuv/unlock', {
        method: 'POST',
        body: '{',
      }),
      { params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }) },
    );
    expect(response.status).toBe(401);
    expect(state.unlock).toHaveBeenCalledWith('abcdefghijklmnopqrstuv', undefined);
  });

  it('does not set a cookie for invalid, expired, or rate-limited attempts', async () => {
    state.unlock.mockResolvedValueOnce({ state: 'invalid' }).mockResolvedValueOnce({
      state: 'expired',
    });
    const request = () =>
      new Request('https://pixb.test/c/abcdefghijklmnopqrstuv/unlock', {
        method: 'POST',
        body: JSON.stringify({ password: 'wrong-password' }),
      });
    expect(
      (
        await unlock(request(), {
          params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await unlock(request(), {
          params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
        })
      ).status,
    ).toBe(410);
    state.rateAllowed.mockReturnValue(false);
    const limited = await unlock(request(), {
      params: Promise.resolve({ uid: 'abcdefghijklmnopqrstuv' }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('set-cookie')).toBeNull();
  });
});

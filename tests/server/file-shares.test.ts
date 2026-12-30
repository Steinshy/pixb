import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({
  row: null as Row | null,
  auth: vi.fn(),
  rateAllowed: vi.fn(),
  linksOpen: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => {
  // One stored file, matched the way the queries ask for it.
  const media = {
    findFirst: async ({ where }: { where: Row }) =>
      state.row && Object.entries(where).every(([key, value]) => state.row![key] === value)
        ? { ...state.row }
        : null,
    findUnique: async () => null,
    update: async ({ data }: { data: Row }) => {
      for (const [key, value] of Object.entries(data))
        if (value !== undefined) state.row![key] = value;
      return { ...state.row };
    },
  };
  const client = { media, $executeRaw: async () => 1 };
  return {
    prisma: {
      ...client,
      $transaction: async (run: (tx: typeof client) => unknown) => run(client),
    },
  };
});
vi.mock('@/lib/server/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/lib/server/appUrl', () => ({ getAppUrl: async () => 'https://pixb.test' }));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromRequest: state.auth,
  getApiKeyFromRequest: async () => null,
  apiKeyHasScope: () => false,
}));
vi.mock('@/lib/server/demo', () => ({
  demoAccount: () => null,
  demoBrowseOnly: () => false,
  shareLinksOpen: state.linksOpen,
}));
vi.mock('@/lib/server/rateLimit', () => ({
  checkRateLimit: state.rateAllowed,
  getClientIp: () => '127.0.0.1',
  rateLimitResponse: () => new Response('{}', { status: 429 }),
}));

import { DELETE, PATCH, POST } from '@/app/api/v1/medias/[id]/share/route';
import { POST as unlock } from '@/app/(recipient)/s/[id]/unlock/route';
import { authorizeMediaRequestAccess } from '@/lib/server/medias/accessKey';

const owner = { user: { id: 7n }, session: { id: 1n } };
const HOUR = 60 * 60 * 1000;
type Change = typeof PATCH;
async function change(method: Change, body?: unknown) {
  state.auth.mockResolvedValue(owner);
  const response = await method(
    new Request('http://local/api/v1/medias/3/share', {
      method: 'PATCH',
      body: body === undefined ? undefined : JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: '3' }) } as never,
  );
  state.auth.mockResolvedValue(null);
  return response;
}
const tryPassword = (password: unknown, id = `${state.row!.uid}.jpg`) =>
  unlock(
    new Request(`https://pixb.test/s/${id}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
    { params: Promise.resolve({ id }) },
  );
async function visitorOpens(cookie?: string) {
  const request = new Request('https://pixb.test/raw/x', { headers: cookie ? { cookie } : {} });
  return (await authorizeMediaRequestAccess(state.row as never, request)).ok;
}
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0];

beforeEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.stubEnv('JWT_SECRET', 'test-secret');
  state.auth.mockResolvedValue(null);
  state.rateAllowed.mockReturnValue(true);
  state.linksOpen.mockResolvedValue(true);
  state.row = {
    id: 3n,
    uid: 'shared-file',
    user_id: 7n,
    filename: 'boat.jpg',
    mime_type: 'image/jpeg',
    size: 5n,
    created_at: new Date(0),
    timeline_at: new Date(0),
    deleted_at: null,
    live_photo_id: null,
    is_shared: true,
    is_favorite: false,
    share_password_digest: null,
    share_expires_at: null,
  };
});

describe('a file link with a password', () => {
  it('locks the page and every direct address until the password is given', async () => {
    expect(await visitorOpens()).toBe(true);
    const response = await change(PATCH, { password: 'quiet boat' });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      file: { shared: true, passwordProtected: true, expiresAt: null },
      shareUrl: 'https://pixb.test/s/shared-file.jpg',
    });
    // Neither the password nor its hash ever leaves the server.
    expect(JSON.stringify(body)).not.toMatch(/quiet boat|\$2/);
    expect(await visitorOpens()).toBe(false);
    expect((await tryPassword('wrong')).status).toBe(401);

    const unlocked = await tryPassword('quiet boat');
    expect(unlocked.status).toBe(200);
    expect(unlocked.headers.get('set-cookie')).toMatch(/Path=\/;.*Secure.*HttpOnly/i);
    expect(await visitorOpens(`other=1; ${cookieOf(unlocked)}`)).toBe(true);
    expect(await visitorOpens('pixb_file_unlock_shared-file=%E0%A4%A')).toBe(false);
  });

  it('asks again once the password changes, and never after it is removed', async () => {
    await change(PATCH, { password: 'one' });
    const cookie = cookieOf(await tryPassword('one'));
    await change(PATCH, { password: 'one' });
    expect(await visitorOpens(cookie)).toBe(false);
    await change(PATCH, { password: null });
    expect(await visitorOpens()).toBe(true);
  });

  it('always opens for its owner', async () => {
    await change(PATCH, { password: 'one' });
    state.auth.mockResolvedValue(owner);
    expect(await visitorOpens()).toBe(true);
  });

  it('limits guesses, and gives nothing away about links that do not exist', async () => {
    expect((await tryPassword('x', 'missing')).status).toBe(401);
    expect((await tryPassword('x', 'not a link')).status).toBe(401);
    expect((await tryPassword(undefined)).status).toBe(401);
    // A link without a password has nothing to unlock.
    expect((await tryPassword('x')).status).toBe(401);
    await change(PATCH, { password: 'one' });
    state.linksOpen.mockResolvedValue(false);
    expect((await tryPassword('one')).status).toBe(401);
    state.rateAllowed.mockReturnValue(false);
    expect((await tryPassword('one')).status).toBe(429);
  });
});

describe('a file link that expires', () => {
  it('closes at that moment, for visitors who unlocked it too', async () => {
    const expiresAt = new Date(Date.now() + HOUR);
    await change(PATCH, { password: 'one', expiresAt: expiresAt.toISOString() });
    const cookie = cookieOf(await tryPassword('one'));
    expect(await visitorOpens(cookie)).toBe(true);
    vi.useFakeTimers({ now: expiresAt, toFake: ['Date'] });
    expect(await visitorOpens(cookie)).toBe(false);
    expect((await tryPassword('one')).status).toBe(410);
    // The owner can bring the same link back.
    await change(PATCH, { expiresAt: null, password: null });
    expect(await visitorOpens()).toBe(true);
  });
});

describe('changing a file link', () => {
  it('leaves out what is not mentioned', async () => {
    const expiresAt = new Date(Date.now() + HOUR).toISOString();
    await change(PATCH, { password: 'one' });
    const { file } = await (await change(PATCH, { expiresAt })).json();
    expect(file).toMatchObject({ passwordProtected: true, expiresAt });
  });

  it.each([
    ['nothing', {}],
    ['no JSON', undefined],
    ['an empty password', { password: '' }],
    ['an endless password', { password: 'x'.repeat(129) }],
    ['a password that is no text', { password: 5 }],
    ['a past expiry', { expiresAt: '2020-01-01T00:00:00Z' }],
    ['an expiry that is no date', { expiresAt: 'soon' }],
    ['an expiry that is no text', { expiresAt: 5 }],
  ])('refuses %s', async (_, body) => {
    expect((await change(PATCH, body)).status).toBe(422);
    expect(state.row).toMatchObject({ share_password_digest: null, share_expires_at: null });
  });

  it('is only for files that are shared', async () => {
    state.row!.is_shared = false;
    expect((await change(PATCH, { password: 'one' })).status).toBe(404);
  });

  it('starts over when sharing stops', async () => {
    await change(PATCH, {
      password: 'one',
      expiresAt: new Date(Date.now() + HOUR).toISOString(),
    });
    await change(DELETE);
    expect(await visitorOpens()).toBe(false);
    const { file } = await (await change(POST)).json();
    expect(file).toMatchObject({ shared: true, passwordProtected: false, expiresAt: null });
    expect(await visitorOpens()).toBe(true);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  auth: null as unknown,
  touched: [] as string[],
  demoUser: null as unknown,
  allowed: true,
}));
// Any database use fails loudly, so a guarded route that runs past its guard is caught.
vi.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_target, model) =>
        new Proxy(
          {},
          {
            get: (_inner, operation) => () => {
              if (model === 'user' && operation === 'findFirst')
                return Promise.resolve(state.demoUser);
              state.touched.push(`${String(model)}.${String(operation)}`);
              throw new Error('The database should not be reached');
            },
          },
        ),
    },
  ),
}));
vi.mock('@/lib/server/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: vi.fn(async () => state.auth),
}));
const logger = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/server/logger', () => ({
  logger,
  withAppRouteLogger: (fn: unknown) => fn,
}));
// No setup yet, so a missing demo account is not made here.
vi.mock('@/lib/server/instance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/instance')>()),
  isSetupCompleted: vi.fn(async () => false),
}));
const sessions = vi.hoisted(() => ({ startSession: vi.fn() }));
vi.mock('@/lib/server/sessions', () => sessions);
const cookies = vi.hoisted(() => ({
  setPixbSessionCookie: vi.fn(),
  clearPixbSessionCookie: vi.fn(),
}));
vi.mock('@/lib/server/cookies', () => cookies);
vi.mock('@/lib/server/rateLimit', () => ({
  checkRateLimit: vi.fn(() => state.allowed),
  rateLimitResponse: () => Response.json({ message: 'Too many requests' }, { status: 429 }),
  getClientIp: () => '203.0.113.9',
}));

import { GET as enterDemo } from '@/app/demo/route';

const entry = (query = '') => new Request(`http://localhost/demo${query}`);

const member = { user: { id: 7n, role: 0, username: 'demo' }, session: { id: 1n, token: 't' } };
const admin = { user: { id: 1n, role: 1, username: 'owner' }, session: { id: 2n, token: 'u' } };
const params = { params: Promise.resolve({ id: '1' }) };
const request = (method: string) =>
  new Request('http://localhost/api/v1/x', {
    method,
    headers: { 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : '{}',
  });

type Handler = (request: Request, context: typeof params) => Promise<Response>;
const guarded: [string, () => Promise<Handler>, string][] = [
  ['profile', async () => (await import('@/app/api/v1/user/route')).PATCH, 'PATCH'],
  ['password', async () => (await import('@/app/api/v1/user/password/route')).PATCH, 'PATCH'],
  ['account removal', async () => (await import('@/app/api/v1/user/route')).DELETE, 'DELETE'],
  [
    'profile picture',
    async () => (await import('@/app/api/v1/user/update_profile_picture/route')).POST,
    'POST',
  ],
  ['theme', async () => (await import('@/app/api/v1/user/update_theme/route')).PATCH, 'PATCH'],
  ['language', async () => (await import('@/app/api/v1/user/update_locale/route')).PATCH, 'PATCH'],
  [
    'passkey options',
    async () => (await import('@/app/api/v1/user/passkeys/register-options/route')).POST,
    'POST',
  ],
  [
    'passkey registration',
    async () => (await import('@/app/api/v1/user/passkeys/register/route')).POST,
    'POST',
  ],
  [
    'passkey removal',
    async () => (await import('@/app/api/v1/user/passkeys/[id]/route')).DELETE as Handler,
    'DELETE',
  ],
  ['2FA setup', async () => (await import('@/app/api/v1/user/totp/enable/route')).POST, 'POST'],
  ['2FA removal', async () => (await import('@/app/api/v1/user/totp/disable/route')).POST, 'POST'],
  [
    'recovery codes',
    async () => (await import('@/app/api/v1/user/totp/regenerate-codes/route')).POST,
    'POST',
  ],
  [
    '2FA confirmation',
    async () => (await import('@/app/api/v1/user/totp/verify/route')).POST,
    'POST',
  ],
  ['API key creation', async () => (await import('@/app/api/v1/api_keys/route')).POST, 'POST'],
  [
    'API key removal',
    async () => (await import('@/app/api/v1/api_keys/[id]/route')).DELETE as Handler,
    'DELETE',
  ],
  [
    'device sign-out',
    async () => (await import('@/app/api/v1/sessions/[id]/route')).DELETE as Handler,
    'DELETE',
  ],
  [
    'phone app code',
    async () => (await import('@/app/api/v1/sessions/app/code/route')).POST,
    'POST',
  ],
];

beforeEach(() => {
  vi.clearAllMocks();
  state.auth = member;
  state.touched = [];
  state.demoUser = null;
  state.allowed = true;
  process.env.DEMO_ACCOUNT = 'demo';
});
afterEach(() => {
  delete process.env.DEMO_ACCOUNT;
  delete process.env.DEMO_UPLOADS;
});

describe('entering the demo', () => {
  const opened = () => {
    state.demoUser = { id: 7n, role: 0 };
    sessions.startSession.mockResolvedValue({ token: 'signed', expiresAt: new Date(2e12) });
  };

  it('does not exist outside a demo', async () => {
    delete process.env.DEMO_ACCOUNT;
    expect((await enterDemo(entry())).status).toBe(404);
    expect(sessions.startSession).not.toHaveBeenCalled();
  });

  it('signs this device in and opens the library', async () => {
    opened();
    const response = await enterDemo(entry());
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(sessions.startSession).toHaveBeenCalledWith(7n);
    expect(cookies.setPixbSessionCookie).toHaveBeenCalledWith(
      'signed',
      new Date(2e12),
      expect.any(Request),
    );
  });

  it.each([
    ['?next=%2Fs%2Fabc.jpg', '/s/abc.jpg'],
    ['?next=%2Fcollections%2F4', '/collections/4'],
    ['?next=https%3A%2F%2Fevil.example', '/'],
    ['?next=%2F%2Fevil.example', '/'],
    ['?next=%2F%5Cevil.example', '/'],
    ['?next=%2Fdemo%3Fnext%3D%2F', '/'],
    ['?next=', '/'],
  ])('with %s, continues to %s', async (query, location) => {
    opened();
    expect((await enterDemo(entry(query))).headers.get('location')).toBe(location);
  });

  it('refuses an administrator, and says why in the log', async () => {
    state.demoUser = { id: 1n, role: 1 };
    expect((await enterDemo(entry())).status).toBe(404);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(sessions.startSession).not.toHaveBeenCalled();
  });

  it('stays closed before setup, without making the account or touching anything else', async () => {
    state.demoUser = null;
    expect((await enterDemo(entry())).status).toBe(404);
    expect(state.touched).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
    expect(sessions.startSession).not.toHaveBeenCalled();
  });

  it('slows down repeated entries from one address', async () => {
    state.allowed = false;
    expect((await enterDemo(entry())).status).toBe(429);
    expect(sessions.startSession).not.toHaveBeenCalled();
  });
});

describe('what a demo visitor cannot change', () => {
  it.each(guarded)(
    '%s is refused before anything is read or saved',
    async (_name, load, method) => {
      const response = await (await load())(request(method), params);
      expect(response.status).toBe(403);
      expect(state.touched).toEqual([]);
    },
  );

  it.each(guarded)('%s is not refused for an administrator', async (_name, load, method) => {
    state.auth = admin;
    // Past the guard, the route checks the empty body itself or reaches the stubbed database.
    const response = await (await load())(request(method), params).catch(() => null);
    if (response) {
      const body = await response.json().catch(() => ({}));
      expect(body.message).not.toBe('Not available in the demo');
    } else {
      expect(state.touched.length).toBeGreaterThan(0);
    }
  });

  it('a regular account outside a demo is not refused', async () => {
    delete process.env.DEMO_ACCOUNT;
    const { PATCH } = await import('@/app/api/v1/user/update_theme/route');
    expect((await PATCH(request('PATCH'))).status).toBe(422);
  });

  it('uploads are refused before the file is read, unless the demo allows them', async () => {
    const { POST } = await import('@/app/api/v1/uploads/route');
    const upload = () =>
      new Request('http://localhost/api/v1/uploads', {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=x' },
        body: '--x--',
      });
    const refused = await POST(upload(), params);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'forbidden' });
    expect(state.touched).toEqual([]);

    // Past the guard, the route reads the form and rejects one with no file.
    process.env.DEMO_UPLOADS = 'true';
    expect((await POST(upload(), params)).status).toBe(422);
    delete process.env.DEMO_UPLOADS;
    state.auth = admin;
    expect((await POST(upload(), params)).status).toBe(422);
  });

  it.each([
    ['instance', async () => import('@/app/api/v1/instance/route')],
    ['mail', async () => import('@/app/api/v1/settings/smtp/route')],
    ['users', async () => import('@/app/api/v1/users/route')],
  ])('%s settings are samples, read from nowhere and never saved', async (_name, load) => {
    const route = await load();
    const seen = await route.GET(request('GET'));
    expect(seen.status).toBe(200);
    const body = JSON.stringify(await seen.json());
    // Only example addresses, never a real account or mail server.
    for (const [address] of body.matchAll(/[\w.]+@[\w.]+/g))
      expect(address).toMatch(/@example\.com$/);
    expect(state.touched.filter((use) => use !== 'setting.findMany')).toEqual([]);
    const { PATCH, PUT, POST } = route as Partial<Record<string, Handler>>;
    const refused = await (PATCH ?? PUT ?? POST)!(request('POST'), params);
    expect([401, 403]).toContain(refused.status);
    // An administrator still gets the real thing.
    state.auth = admin;
    const real = await route.GET(request('GET')).catch(() => null);
    if (real) expect(JSON.stringify(await real.json())).not.toBe(body);
  });

  it('administration stays closed to regular accounts outside a demo, and to signed-out visitors', async () => {
    const users = await import('@/app/api/v1/users/route');
    delete process.env.DEMO_ACCOUNT;
    expect((await users.GET(request('GET'))).status).toBe(403);
    process.env.DEMO_ACCOUNT = 'demo';
    state.auth = null;
    expect((await users.GET(request('GET'))).status).toBe(401);
  });

  it.each([
    ['files', async () => import('@/app/api/v1/medias/[id]/route')],
    ['collections', async () => import('@/app/api/v1/collections/[id]/route')],
  ])('%s cannot be deleted, unless the demo allows uploads', async (_name, load) => {
    const remove = (await load()).DELETE as Handler;
    const refused = await remove(request('DELETE'), params);
    expect(refused.status).toBe(403);
    expect(state.touched).toEqual([]);
    // Past the guard, the route fails on the stubbed database instead.
    const allowed = async () => {
      const response = await remove(request('DELETE'), params).catch(() => null);
      expect(response?.status).not.toBe(403);
    };
    process.env.DEMO_UPLOADS = 'true';
    await allowed();
    delete process.env.DEMO_UPLOADS;
    state.auth = admin;
    await allowed();
    delete process.env.DEMO_ACCOUNT;
    state.auth = member;
    await allowed();
  });

  it('profile and password changes from forms are refused too', async () => {
    const { updatePassword, updateProfile } = await import('@/lib/actions/profile');
    const { removeProfilePicture } = await import('@/lib/actions/avatars');
    const refused = { error: { message: 'Not available in the demo', status: 403 } };
    expect(await updateProfile({} as never)).toEqual(refused);
    expect(await updatePassword({} as never)).toEqual(refused);
    expect(await removeProfilePicture()).toEqual(refused);
    expect(state.touched).toEqual([]);
  });
});

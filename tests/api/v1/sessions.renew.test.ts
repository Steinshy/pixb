import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/v1/sessions/renew/route';
import {
  getAuthFromSessionToken,
  hashToken,
  signApiKeyToken,
  signSessionToken,
  verifySessionToken,
} from '@/lib/server/auth';

const prismaMock = vi.hoisted(() => ({
  session: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  user: { update: vi.fn() },
}));
const cookieStore = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));
vi.mock('next/headers', () => ({
  cookies: async () => cookieStore,
  headers: async () => new Headers(),
}));

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2030-01-06T12:00:00.000Z');
type Row = { id: bigint; token: string; user_id: bigint; expires_at: Date; user: { id: bigint } };
let row: Row | null;
type Where = { id: bigint; token: string; expires_at: { gt: Date } };
const matches = (where: Where) =>
  row && row.id === where.id && row.token === where.token && row.expires_at > where.expires_at.gt
    ? row
    : null;

const sessionToken = (expiresAt: Date) =>
  signSessionToken({
    session_token: 'raw',
    session_id: '7',
    user_id: '1',
    exp: Math.floor(expiresAt.getTime() / 1000),
  });
const renew = (body: unknown, headers: HeadersInit = {}) =>
  POST(
    new Request('http://local/api/v1/sessions/renew', {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

describe('POST /api/v1/sessions/renew', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now, toFake: ['Date'] });
    process.env.JWT_SECRET = 'test-secret';
    const expires_at = new Date(now.getTime() + 2 * DAY);
    row = { id: 7n, token: hashToken('raw'), user_id: 1n, expires_at, user: { id: 1n } };
    cookieStore.get.mockReturnValue(undefined);
    prismaMock.session.findFirst.mockImplementation(async ({ where }) => {
      const found = matches(where);
      return found && { ...found };
    });
    prismaMock.session.updateMany.mockImplementation(async ({ where, data }) => {
      const found = matches(where);
      if (found) found.expires_at = data.expires_at;
      return { count: found ? 1 : 0 };
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the same session signed in for 30 days from now', async () => {
    const response = await renew({ token: sessionToken(row!.expires_at) });
    const expected = new Date(now.getTime() + 30 * DAY);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.expires_at).toBe(expected.toISOString());
    expect(row!.expires_at).toEqual(expected);
    expect(verifySessionToken(body.token)).toMatchObject({
      session_id: '7',
      session_token: 'raw',
      exp: expected.getTime() / 1000,
    });

    // Past the original expiry, the renewed token still signs in and can renew again.
    vi.setSystemTime(now.getTime() + 20 * DAY);
    expect((await getAuthFromSessionToken(body.token))?.user?.id).toBe(1n);
    expect((await renew({ token: body.token })).status).toBe(200);
    expect(row!.expires_at).toEqual(new Date(now.getTime() + 50 * DAY));
  });

  it('refuses a session that expired', async () => {
    const token = sessionToken(row!.expires_at);
    vi.setSystemTime(now.getTime() + 3 * DAY);
    expect((await renew({ token })).status).toBe(401);
    expect(prismaMock.session.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a session that was signed out from another device', async () => {
    const token = sessionToken(row!.expires_at);
    row = null;
    const response = await renew({ token });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'unauthorized' });
  });

  it('lets a sign-out win when it lands during a renewal', async () => {
    const token = sessionToken(row!.expires_at);
    prismaMock.session.findFirst.mockImplementationOnce(async () => {
      const found = row;
      row = null;
      return found;
    });
    const response = await renew({ token });
    expect(response.status).toBe(401);
    expect(await response.json()).not.toHaveProperty('token');
  });

  it('never renews from the browser cookie', async () => {
    const token = sessionToken(row!.expires_at);
    cookieStore.get.mockReturnValue({ value: token });
    const response = await renew({}, { cookie: `pixb_session=${token}` });
    expect(response.status).toBe(401);
    expect(prismaMock.session.updateMany).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed JSON', '{'],
    ['an empty token', { token: '' }],
    ['a token that is not text', { token: 42 }],
    ['a forged token', { token: 'invalid' }],
  ])('refuses %s', async (_label, body) => {
    expect((await renew(body)).status).toBe(401);
    expect(prismaMock.session.updateMany).not.toHaveBeenCalled();
  });

  it('refuses an API key', async () => {
    const token = signApiKeyToken({ user_id: '1', token: 'raw' });
    expect((await renew({ token })).status).toBe(401);
  });
});

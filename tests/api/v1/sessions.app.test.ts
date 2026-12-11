import crypto from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST as swapCode } from '@/app/api/v1/sessions/app/route';
import { POST as createCode } from '@/app/api/v1/sessions/app/code/route';
import { getAuthFromSessionToken, hashToken, signSessionToken } from '@/lib/server/auth';

const prismaMock = vi.hoisted(() => ({
  session: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  user: { update: vi.fn() },
}));
const cookieStore = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
const limit = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));
vi.mock('next/headers', () => ({
  cookies: async () => cookieStore,
  headers: async () => new Headers({ 'user-agent': 'PixB for Android' }),
}));
vi.mock('@/lib/server/rateLimit', async (original) => ({
  ...(await original<typeof import('@/lib/server/rateLimit')>()),
  checkRateLimit: limit,
}));

type Row = { id: bigint; token: string; user_id: bigint; expires_at: Date; user: { id: bigint } };
type Where = { id: bigint; token?: string; user_id: bigint; expires_at: { gt: Date } };
let rows: Row[];
const now = new Date('2030-01-06T12:00:00.000Z');
const later = new Date('2030-01-10T12:00:00.000Z');

const verifier = crypto.randomBytes(32).toString('base64url');
const challengeFor = (value: string) =>
  crypto.createHash('sha256').update(value).digest('base64url');
const post = (route: typeof swapCode, body: unknown, headers: HeadersInit = {}) =>
  route(
    new Request('http://local/api', {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const browserSignedInAs = (userId: bigint, sessionId: bigint) => {
  const raw = `browser-${sessionId}`;
  rows.push({
    id: sessionId,
    token: hashToken(raw),
    user_id: userId,
    expires_at: later,
    user: { id: userId },
  });
  cookieStore.get.mockReturnValue({
    value: signSessionToken({
      session_token: raw,
      session_id: String(sessionId),
      user_id: String(userId),
    }),
  });
};
const approve = async () => {
  const response = await post(createCode, { challenge: challengeFor(verifier) });
  expect(response.status).toBe(200);
  return (await response.json()).code as string;
};

describe('signing in to the phone app through the browser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now, toFake: ['Date'] });
    process.env.JWT_SECRET = 'test-secret';
    limit.mockReturnValue(true);
    rows = [];
    cookieStore.get.mockReturnValue(undefined);
    prismaMock.session.findFirst.mockImplementation(async ({ where }: { where: Where }) => {
      return (
        rows.find(
          (row) =>
            row.id === where.id &&
            row.user_id === where.user_id &&
            (where.token === undefined || row.token === where.token) &&
            row.expires_at > where.expires_at.gt,
        ) ?? null
      );
    });
    prismaMock.session.create.mockImplementation(async ({ data }) => {
      const row = { ...data, id: 900n, user: { id: data.user_id } };
      rows.push(row);
      return row;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the app its own session and leaves the browser alone', async () => {
    browserSignedInAs(1n, 10n);
    const code = await approve();
    const response = await post(swapCode, { code, verifier });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.expires_at).toBe('2030-01-13T12:00:00.000Z');

    const auth = await getAuthFromSessionToken(body.token);
    expect(auth?.user?.id).toBe(1n);
    expect(auth?.session?.id).toBe(900n);
    expect(auth?.session?.user_agent).toBe('PixB for Android');
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(rows.map((row) => row.id)).toEqual([10n, 900n]);
  });

  it('works only once', async () => {
    browserSignedInAs(1n, 10n);
    const code = await approve();
    const [first, second] = await Promise.all([
      post(swapCode, { code, verifier }),
      post(swapCode, { code, verifier }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 401]);
    expect(prismaMock.session.create).toHaveBeenCalledOnce();
  });

  it('is useless to another app, and spent once another app has tried it', async () => {
    browserSignedInAs(1n, 10n);
    const code = await approve();
    const stolen = await post(swapCode, { code, verifier: 'x'.repeat(43) });
    expect(stolen.status).toBe(401);
    expect((await post(swapCode, { code, verifier })).status).toBe(401);
    expect(prismaMock.session.create).not.toHaveBeenCalled();
  });

  it('expires after a minute', async () => {
    browserSignedInAs(1n, 10n);
    const code = await approve();
    vi.setSystemTime(now.getTime() + 60_000);
    expect((await post(swapCode, { code, verifier })).status).toBe(401);
  });

  it('replaces an earlier code for the same person, not for anyone else', async () => {
    browserSignedInAs(2n, 20n);
    const other = await approve();
    browserSignedInAs(1n, 10n);
    const first = await approve();
    const second = await approve();
    expect((await post(swapCode, { code: first, verifier })).status).toBe(401);
    expect((await post(swapCode, { code: second, verifier })).status).toBe(200);
    expect((await post(swapCode, { code: other, verifier })).status).toBe(200);
  });

  it('is refused when the browser signed out before the app used it', async () => {
    browserSignedInAs(1n, 10n);
    const code = await approve();
    rows = [];
    expect((await post(swapCode, { code, verifier })).status).toBe(401);
    expect(prismaMock.session.create).not.toHaveBeenCalled();
  });

  it('only creates codes for a signed-in browser on this site', async () => {
    const body = { challenge: challengeFor(verifier) };
    expect((await post(createCode, body)).status).toBe(401);
    browserSignedInAs(1n, 10n);
    const crossSite = await post(createCode, body, { 'sec-fetch-site': 'cross-site' });
    expect(crossSite.status).toBe(403);
  });

  it.each([
    ['a missing challenge', {}],
    ['a short challenge', { challenge: 'abc' }],
    ['a challenge with other characters', { challenge: '*'.repeat(43) }],
    ['malformed JSON', '{'],
  ])('rejects %s', async (_label, body) => {
    browserSignedInAs(1n, 10n);
    expect((await post(createCode, body)).status).toBe(422);
  });

  it.each([
    ['nothing', {}],
    ['no verifier', { code: 'unknown' }],
    ['an unknown code', { code: 'unknown', verifier }],
    ['malformed JSON', '{'],
  ])('refuses to sign in with %s', async (_label, body) => {
    expect((await post(swapCode, body)).status).toBe(401);
  });

  it('limits repeated attempts', async () => {
    limit.mockReturnValue(false);
    expect((await post(swapCode, { code: 'unknown', verifier })).status).toBe(429);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/v1/sessions/verify-totp/route';

const prismaMock = vi.hoisted(() => ({
  authChallenge: { findUnique: vi.fn(), deleteMany: vi.fn() },
  user: { findUnique: vi.fn() },
  totpSecret: { findUnique: vi.fn() },
  recoveryCode: { findMany: vi.fn(), updateMany: vi.fn() },
}));
const startSession = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));
vi.mock('@/lib/server/sessions', () => ({ startSession }));
vi.mock('@/lib/server/cookies', () => ({ setPixbSessionCookie: vi.fn() }));
vi.mock('@/lib/server/totp', async (original) => ({
  ...(await original<typeof import('@/lib/server/totp')>()),
  decryptTotpSecret: () => 'secret',
  verifyTotpToken: () => true,
  verifyRecoveryCode: async () => true,
}));

// The real limiter keeps its counts for the whole file: every test signs in its own account,
// and every request comes from its own address.
let account = 0n;
let visitor = 0;

const signIn = (code: string, isRecovery = false) =>
  POST(
    new Request('http://localhost', {
      method: 'POST',
      headers: { 'x-forwarded-for': `203.0.113.${++visitor}` },
      body: JSON.stringify({ challenge: 'challenge', code, is_recovery: isRecovery }),
    }),
  );

describe('second step of sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.authChallenge.findUnique.mockResolvedValue({
      id: 1n,
      type: 'totp',
      user_id: ++account,
      expires_at: new Date(Date.now() + 3_600_000),
    });
    prismaMock.authChallenge.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.user.findUnique.mockResolvedValue({ id: account });
    prismaMock.totpSecret.findUnique.mockResolvedValue({ enabled: true, secret: 'enc' });
    prismaMock.recoveryCode.findMany.mockResolvedValue([{ id: 7n, code: 'hash' }]);
    prismaMock.recoveryCode.updateMany.mockResolvedValue({ count: 1 });
    startSession.mockResolvedValue({ token: 'token', expiresAt: new Date() });
  });

  it('accepts a code once per account for as long as the code lasts', async () => {
    vi.useFakeTimers();
    try {
      expect((await signIn('123456')).status).toBe(200);
      vi.advanceTimersByTime(89_000);
      prismaMock.authChallenge.deleteMany.mockClear();
      const again = await signIn('123456');
      expect(again.status).toBe(400);
      expect(await again.json()).toMatchObject({ message: 'Invalid code.' });
      // The challenge is kept, so the next code still works.
      expect(prismaMock.authChallenge.deleteMany).not.toHaveBeenCalled();
      expect((await signIn('654321')).status).toBe(200);
      vi.advanceTimersByTime(2_000);
      expect((await signIn('123456')).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])(
    'opens one session per challenge and spends nothing on the loser (recovery: %s)',
    async (isRecovery) => {
      prismaMock.authChallenge.deleteMany.mockResolvedValue({ count: 0 });
      const response = await signIn('123456', isRecovery);
      expect(await response.json()).toMatchObject({ message: 'Challenge expired or invalid.' });
      expect(response.status).toBe(400);
      expect(prismaMock.recoveryCode.updateMany).not.toHaveBeenCalled();
      expect(startSession).not.toHaveBeenCalled();
    },
  );

  it('accepts a recovery code only if this request is the one that spends it', async () => {
    expect((await signIn('AAAA-1111', true)).status).toBe(200);
    expect(prismaMock.recoveryCode.updateMany).toHaveBeenCalledWith({
      where: { id: 7n, used: false },
      data: { used: true, used_at: expect.any(Date) },
    });
    startSession.mockClear();
    prismaMock.recoveryCode.updateMany.mockResolvedValue({ count: 0 });
    expect((await signIn('AAAA-1111', true)).status).toBe(400);
    expect(startSession).not.toHaveBeenCalled();
  });

  it('limits attempts per account however many addresses they come from', async () => {
    for (let i = 0; i < 10; i++) expect((await signIn(`00000${i}`)).status).toBe(200);
    expect((await signIn('999999')).status).toBe(429);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST as requestReset } from '@/app/api/v1/password-resets/route';
import { POST as confirmReset } from '@/app/api/v1/password-resets/confirm/route';
import { logger } from '@/lib/server/logger';
import { checkRateLimit } from '@/lib/server/rateLimit';

const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  user: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  passwordReset: {
    create: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  apiKey: { deleteMany: vi.fn() },
  session: {
    deleteMany: vi.fn(),
  },
  setting: {
    findMany: vi.fn(),
  },
}));

const emailMock = vi.hoisted(() => ({
  isEmailConfigured: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));

// Work left for after the answer, run by the test when it wants to.
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => later.tasks.push(task),
}));
const runLater = () => Promise.all(later.tasks.splice(0).map((task) => task()));

const instanceMock = vi.hoisted(() => ({
  getInstanceSettings: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('@/lib/server/logger', () => ({
  withAppRouteLogger: (fn: (req: Request) => Promise<Response>) => fn,
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('@/lib/server/rateLimit', () => ({
  checkRateLimit: vi.fn(() => true),
  rateLimitResponse: vi.fn(
    () => new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 }),
  ),
  getClientIp: vi.fn(() => '127.0.0.1'),
}));

vi.mock('@/lib/server/email', () => emailMock);

vi.mock('@/lib/server/instance', () => instanceMock);

vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn(() => 'hashed-password'),
  },
}));

function makeRequest(body: object): Request {
  return new Request('http://localhost/api/v1/password-resets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('password-resets API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    later.tasks.length = 0;
    prismaMock.$transaction.mockImplementation(async (action) => action(prismaMock));
    prismaMock.passwordReset.updateMany.mockResolvedValue({ count: 1 });
  });

  describe('POST /password-resets (request)', () => {
    it('always returns 200 to prevent email enumeration', async () => {
      emailMock.isEmailConfigured.mockResolvedValue(false);

      const res = await requestReset(makeRequest({ email: 'test@test.com' }));
      expect(res.status).toBe(200);
    });

    it('creates reset record and sends email for valid user', async () => {
      emailMock.isEmailConfigured.mockResolvedValue(true);
      emailMock.sendPasswordResetEmail.mockResolvedValue(true);
      prismaMock.user.findFirst.mockResolvedValue({
        id: BigInt(1),
        email: 'user@test.com',
        locale: 'fr',
      });
      prismaMock.passwordReset.create.mockResolvedValue({});
      instanceMock.getInstanceSettings.mockResolvedValue({
        publicUrl: 'https://pixb.test.com',
        instanceName: 'PixB Test',
      });

      const res = await requestReset(makeRequest({ email: 'user@test.com' }));
      expect(res.status).toBe(200);
      // The answer never waits for the mail server, which would show that the account exists.
      expect(emailMock.sendPasswordResetEmail).not.toHaveBeenCalled();
      await runLater();
      expect(prismaMock.passwordReset.create).toHaveBeenCalled();
      expect(emailMock.sendPasswordResetEmail).toHaveBeenCalledWith(
        'user@test.com',
        expect.stringContaining('https://pixb.test.com/reset-password?token='),
        'fr',
      );
      expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
        where: { email: 'user@test.com' },
        select: { id: true, email: true, locale: true },
      });
    });

    it('logs a reset that fails after the answer', async () => {
      emailMock.isEmailConfigured.mockResolvedValue(true);
      prismaMock.user.findFirst.mockResolvedValue({ id: 1n, email: 'user@test.com' });
      prismaMock.passwordReset.create.mockRejectedValueOnce(new Error('offline'));
      instanceMock.getInstanceSettings.mockResolvedValue({ publicUrl: 'https://pixb.test.com' });

      expect((await requestReset(makeRequest({ email: 'user@test.com' }))).status).toBe(200);
      await runLater();
      expect(logger.error).toHaveBeenCalled();
      expect(emailMock.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it.each(['production', 'development'])(
      'does not use Host headers for reset links in %s',
      async (mode) => {
        vi.stubEnv('NODE_ENV', mode);
        emailMock.isEmailConfigured.mockResolvedValue(true);
        prismaMock.user.findFirst.mockResolvedValue({
          id: BigInt(1),
          email: 'user@test.com',
        });
        instanceMock.getInstanceSettings.mockResolvedValue({
          publicUrl: '',
          instanceName: 'PixB Test',
        });

        const res = await requestReset(
          new Request('http://localhost/api/v1/password-resets', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              host: 'evil.test',
            },
            body: JSON.stringify({ email: 'user@test.com' }),
          }),
        );

        expect(res.status).toBe(200);
        expect(prismaMock.passwordReset.create).not.toHaveBeenCalled();
        expect(emailMock.sendPasswordResetEmail).not.toHaveBeenCalled();
      },
    );

    it.each([null, { id: 1n, email: 'user@test.com' }])(
      'limits requests per mailbox the same way whether or not it has an account (%#)',
      async (account) => {
        emailMock.isEmailConfigured.mockResolvedValue(true);
        prismaMock.user.findFirst.mockResolvedValue(account);
        vi.mocked(checkRateLimit).mockReturnValueOnce(true).mockReturnValueOnce(false);

        const res = await requestReset(makeRequest({ email: ' User@Test.com ' }));

        expect(res.status).toBe(429);
        expect(checkRateLimit).toHaveBeenLastCalledWith('password-reset:account:user@test.com', {
          maxAttempts: 3,
        });
        expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
      },
    );

    it('returns 200 without sending email for unknown user', async () => {
      emailMock.isEmailConfigured.mockResolvedValue(true);
      prismaMock.user.findFirst.mockResolvedValue(null);

      const res = await requestReset(makeRequest({ email: 'nobody@test.com' }));
      expect(res.status).toBe(200);
      expect(prismaMock.passwordReset.create).not.toHaveBeenCalled();
    });
  });

  describe('POST /password-resets/confirm', () => {
    it('returns 400 for missing token', async () => {
      const res = await confirmReset(makeRequest({ password: 'Newpass123!' }));
      expect(res.status).toBe(400);
    });

    it.each(['', 'short', 'aaaaaaaa', 'NoSymbol123'])(
      'refuses the password "%s" and keeps the reset link usable',
      async (password) => {
        const res = await confirmReset(makeRequest({ token: 'abc', password }));
        expect(res.status).toBe(422);
        expect((await res.json()).items).toEqual({ password: ['is invalid'] });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
      },
    );

    it('returns 400 for expired token', async () => {
      prismaMock.passwordReset.findUnique.mockResolvedValue({
        id: BigInt(1),
        token_hash: 'hash',
        used: false,
        expires_at: new Date(Date.now() - 1000), // expired
        user_id: BigInt(1),
      });

      const res = await confirmReset(makeRequest({ token: 'validtoken', password: 'Newpass123!' }));
      expect(res.status).toBe(400);
    });

    it('returns 400 for used token', async () => {
      prismaMock.passwordReset.findUnique.mockResolvedValue({
        id: BigInt(1),
        token_hash: 'hash',
        used: true,
        expires_at: new Date(Date.now() + 60000),
        user_id: BigInt(1),
      });

      const res = await confirmReset(makeRequest({ token: 'validtoken', password: 'Newpass123!' }));
      expect(res.status).toBe(400);
    });

    const validLink = {
      id: BigInt(4),
      token_hash: 'hash',
      used: false,
      expires_at: new Date(Date.now() + 60000),
      user_id: BigInt(1),
    };

    it('resets the password, signs everyone out and retires the other links', async () => {
      prismaMock.passwordReset.findUnique.mockResolvedValue(validLink);
      const res = await confirmReset(makeRequest({ token: 'validtoken', password: 'Newpass123!' }));
      expect(res.status).toBe(200);
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: BigInt(1) },
        data: { password_digest: 'hashed-password' },
      });
      expect(prismaMock.session.deleteMany).toHaveBeenCalledWith({
        where: { user_id: BigInt(1) },
      });
      expect(prismaMock.apiKey.deleteMany).toHaveBeenCalledWith({
        where: { user_id: BigInt(1) },
      });
      expect(prismaMock.passwordReset.updateMany).toHaveBeenLastCalledWith({
        where: { user_id: BigInt(1), used: false },
        data: { used: true, used_at: expect.any(Date) },
      });
    });

    it('refuses a link another request used first', async () => {
      prismaMock.passwordReset.findUnique.mockResolvedValue(validLink);
      prismaMock.passwordReset.updateMany.mockResolvedValueOnce({ count: 0 });
      const res = await confirmReset(makeRequest({ token: 'validtoken', password: 'Newpass123!' }));
      expect(res.status).toBe(400);
      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.session.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('abuse and malformed input', () => {
    const malformed = (url: string) =>
      new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{',
      });

    it.each([
      ['request', requestReset],
      ['confirm', confirmReset],
    ])('rate limits repeated %s attempts before touching the database', async (_name, handler) => {
      vi.mocked(checkRateLimit).mockReturnValueOnce(false);
      const res = await handler(
        makeRequest({ email: 'a@b.c', token: 't', password: 'Newpass123!' }),
      );
      expect(res.status).toBe(429);
      expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
      expect(prismaMock.passwordReset.findUnique).not.toHaveBeenCalled();
    });

    it('answers a malformed reset request like any other without sending email', async () => {
      emailMock.isEmailConfigured.mockResolvedValue(true);
      const res = await requestReset(malformed('http://localhost/api/v1/password-resets'));
      expect(res.status).toBe(200);
      expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
      expect(emailMock.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('rejects a malformed confirmation as an invalid token', async () => {
      const res = await confirmReset(malformed('http://localhost/api/v1/password-resets/confirm'));
      expect(res.status).toBe(400);
      expect(prismaMock.passwordReset.findUnique).not.toHaveBeenCalled();
    });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from '@/app/api/v1/recover/route';
import { checkRateLimit } from '@/lib/server/rateLimit';

const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  setting: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  user: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  apiKey: { deleteMany: vi.fn() },
  session: {
    deleteMany: vi.fn(),
  },
  passwordReset: { updateMany: vi.fn() },
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('@/lib/server/logger', () => ({
  withAppRouteLogger: (fn: (req: Request) => Promise<Response>) => fn,
}));

vi.mock('@/lib/server/rateLimit', () => ({
  checkRateLimit: vi.fn(() => true),
  rateLimitResponse: vi.fn(
    () => new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 }),
  ),
  getClientIp: vi.fn(() => '127.0.0.1'),
}));

vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn(() => 'hashed-password'),
  },
}));

function makeRequest(body?: object): Request {
  return new Request('http://localhost/api/v1/recover', {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('recover API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (action) => action(prismaMock));
    prismaMock.setting.updateMany.mockResolvedValue({ count: 1 });
    delete process.env.RECOVERY_MODE;
  });

  describe('GET', () => {
    it('returns available: false when RECOVERY_MODE is not set', async () => {
      const res = await GET(makeRequest());
      const data = await res.json();
      expect(data.available).toBe(false);
    });

    it('returns available: false when recovery.used is true', async () => {
      process.env.RECOVERY_MODE = 'true';
      prismaMock.setting.findUnique.mockResolvedValue({ value: 'true' });

      const res = await GET(makeRequest());
      const data = await res.json();
      expect(data.available).toBe(false);
    });

    it('returns available: true with masked username when recovery mode active', async () => {
      process.env.RECOVERY_MODE = 'true';
      prismaMock.setting.findUnique.mockResolvedValue({ value: 'false' });
      prismaMock.user.findFirst.mockResolvedValue({ username: 'admin' });

      const res = await GET(makeRequest());
      const data = await res.json();
      expect(data.available).toBe(true);
      expect(data.username).toBe('a***n');
    });
  });

  describe('POST', () => {
    it('refuses an unarmed recovery even when the environment toggle is enabled', async () => {
      process.env.RECOVERY_MODE = 'true';
      prismaMock.setting.findUnique.mockResolvedValue(null);
      expect((await POST(makeRequest({ password: 'Newpassword123!' }))).status).toBe(403);
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('does not overwrite a password if another request consumed recovery first', async () => {
      process.env.RECOVERY_MODE = 'true';
      prismaMock.setting.findUnique.mockResolvedValue({ value: 'false' });
      prismaMock.user.findFirst.mockResolvedValue({ id: 1n });
      prismaMock.setting.updateMany.mockResolvedValue({ count: 0 });
      expect((await POST(makeRequest({ password: 'Newpassword123!' }))).status).toBe(403);
      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.session.deleteMany).not.toHaveBeenCalled();
    });
    it('returns 403 when recovery mode not available', async () => {
      const res = await POST(makeRequest({ password: 'Newpassword123!' }));
      expect(res.status).toBe(403);
    });

    it.each(['short', 'aaaaaaaa', 'NoSymbol123'])(
      'refuses the password "%s" and keeps recovery available',
      async (password) => {
        process.env.RECOVERY_MODE = 'true';
        prismaMock.setting.findUnique.mockResolvedValue({ value: 'false' });
        const res = await POST(makeRequest({ password }));
        expect(res.status).toBe(422);
        expect((await res.json()).items).toEqual({ password: ['is invalid'] });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
      },
    );

    it('resets admin password successfully', async () => {
      process.env.RECOVERY_MODE = 'true';
      prismaMock.setting.findUnique.mockResolvedValue({ value: 'false' });
      prismaMock.user.findFirst.mockResolvedValue({ id: BigInt(1) });
      prismaMock.user.update.mockResolvedValue({});
      prismaMock.session.deleteMany.mockResolvedValue({});

      const res = await POST(makeRequest({ password: 'Newpassword123!' }));
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.message).toBe('Password reset successfully.');
      expect(prismaMock.$transaction).toHaveBeenCalled();
      expect(prismaMock.apiKey.deleteMany).toHaveBeenCalledWith({
        where: { user_id: BigInt(1) },
      });
    });
  });

  describe('edge cases', () => {
    beforeEach(() => {
      process.env.RECOVERY_MODE = 'true';
      prismaMock.setting.findUnique.mockResolvedValue({ value: 'false' });
    });

    it('reports recovery unavailable when no admin account exists', async () => {
      prismaMock.user.findFirst.mockResolvedValue(null);
      expect(await (await GET(makeRequest())).json()).toEqual({ available: false });
      const res = await POST(makeRequest({ password: 'Long-enough1' }));
      expect(res.status).toBe(404);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['ab', 'a*'],
      ['a', 'a'],
    ])('masks the short admin username %s as %s', async (username, masked) => {
      prismaMock.user.findFirst.mockResolvedValue({ username });
      expect(await (await GET(makeRequest())).json()).toEqual({
        available: true,
        username: masked,
      });
    });

    it('rate limits repeated recovery attempts', async () => {
      vi.mocked(checkRateLimit).mockReturnValueOnce(false);
      const res = await POST(makeRequest({ password: 'Long-enough1' }));
      expect(res.status).toBe(429);
      expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    });

    it('rejects a malformed recovery body as a missing password', async () => {
      const res = await POST(
        new Request('http://localhost/api/v1/recover', { method: 'POST', body: '{' }),
      );
      expect(res.status).toBe(422);
      expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    });
  });
});

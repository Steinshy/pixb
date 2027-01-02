import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from '@/app/api/v1/users/route';
import { PATCH } from '@/app/api/v1/users/[id]/route';
import { DELETE as deleteUser } from '@/app/api/v1/users/[id]/delete/route';

const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
  user: {
    count: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  media: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  collection: {
    deleteMany: vi.fn(),
  },
  apiKey: {
    deleteMany: vi.fn(),
  },
  session: {
    deleteMany: vi.fn(),
  },
  passwordReset: { updateMany: vi.fn() },
  setting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
}));

const authMock = vi.hoisted(() => ({
  getAuthFromRequest: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('@/lib/server/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/auth')>('@/lib/server/auth');
  return {
    ...actual,
    getAuthFromRequest: authMock.getAuthFromRequest,
  };
});

vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn(() => 'hashed-password'),
  },
}));

vi.mock('fs/promises', () => ({
  rm: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/lib/server/storagePaths', () => ({
  getMediaStorageDir: vi.fn(() => Promise.resolve('/tmp/test-storage')),
}));

vi.mock('@/lib/server/medias/cache', () => ({
  rebuildUserCache: vi.fn(() => Promise.resolve()),
  rebuildFolderCachesForUser: vi.fn(() => Promise.resolve()),
  debouncedRebuildFolderCachesForUser: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/lib/server/medias/storage', () => ({
  deleteMediaFiles: vi.fn(() => Promise.resolve()),
}));

function buildAuth(role: number) {
  const now = new Date('2024-01-01T00:00:00Z');
  return {
    user: {
      id: BigInt(1),
      username: 'admin',
      email: 'admin@example.com',
      role,
      quota: 1,
      cached_quota_used: BigInt(0),
      cached_media_count: 0,
      created_at: now,
      updated_at: now,
      marked_for_deletion: false,
      avatar_data: null,
    },
    session: { id: BigInt(10) },
    payload: {},
  };
}

describe('/api/v1/users', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.media.findMany.mockResolvedValue([]);
    prismaMock.setting.findUnique.mockResolvedValue(null);
  });

  it('rejects unauthenticated list', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(null);
    const response = await GET(new Request('http://localhost/api/v1/users'));
    expect(response.status).toBe(401);
  });

  it('rejects non-admin list', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(0));
    const response = await GET(new Request('http://localhost/api/v1/users'));
    expect(response.status).toBe(403);
  });

  it('opens the first page when the page is not a number', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.count.mockResolvedValue(0);
    prismaMock.user.findMany.mockResolvedValue([]);
    const response = await GET(new Request('http://localhost/api/v1/users?page=abc'));
    expect(response.status).toBe(200);
    expect((await response.json()).pagy.page).toBe(1);
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0 }));
  });

  it('returns users for admin', async () => {
    const now = new Date('2024-01-01T00:00:00Z');
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.count.mockResolvedValue(1);
    prismaMock.user.findMany.mockResolvedValue([
      {
        id: BigInt(2),
        username: 'user',
        email: 'user@example.com',
        role: 0,
        quota: 1,
        cached_quota_used: BigInt(0),
        cached_media_count: 0,
        created_at: now,
        updated_at: now,
        marked_for_deletion: false,
        avatar_data: null,
      },
    ]);

    const response = await GET(new Request('http://localhost/api/v1/users?page=1'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.users.data.length).toBe(1);
  });

  it('searches users by name or email on the requested page', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.count.mockResolvedValue(30);
    prismaMock.user.findMany.mockResolvedValue([]);

    const response = await GET(new Request('http://localhost/api/v1/users?page=2&query=ann'));

    expect(response.status).toBe(200);
    const where = {
      OR: [
        { username: { contains: 'ann', mode: 'insensitive' } },
        { email: { contains: 'ann', mode: 'insensitive' } },
      ],
    };
    expect(prismaMock.user.count).toHaveBeenCalledWith({ where });
    const [{ skip, take }] = prismaMock.user.findMany.mock.calls[0];
    expect(skip).toBe(take);
  });

  it('looks up a new name and email as plain text', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.findFirst.mockResolvedValue({ id: BigInt(4) });
    await POST(
      new Request('http://localhost/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({ user: { username: 'a_ice', email: ['a%@example.com'] } }),
      }),
    );
    expect(prismaMock.user.findFirst.mock.calls.map(([query]) => query.where)).toEqual([
      { username: 'a_ice', id: { not: BigInt(0) } },
      { email: 'a%@example.com', id: { not: BigInt(0) } },
    ]);
  });

  it('rejects creating a user whose username or email is already taken', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.findFirst.mockResolvedValue({ id: BigInt(4) });
    const response = await POST(
      new Request('http://localhost/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({
          user: {
            username: 'existing',
            email: 'existing@example.com',
            password: 'StrongPassword!2345',
            password_confirmation: 'StrongPassword!2345',
          },
        }),
      }),
    );
    expect(response.status).toBe(422);
    const body = JSON.stringify(await response.json());
    expect(body.match(/has already been taken/g)).toHaveLength(2);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('rejects create for non-admin', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(0));
    const response = await POST(
      new Request('http://localhost/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({ user: { username: 'test', email: 'test@example.com' } }),
      }),
    );
    expect(response.status).toBe(403);
  });

  it('validates create payload', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    const response = await POST(
      new Request('http://localhost/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({
          user: {
            username: 'bad',
            email: 'bad',
            password: 'short',
            password_confirmation: 'short',
          },
        }),
      }),
    );
    expect(response.status).toBe(422);
  });

  it.each([undefined, 0, 1])('creates a user with optional storage limit %s', async (quota) => {
    const now = new Date('2024-01-01T00:00:00Z');
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.create.mockResolvedValue({
      id: BigInt(3),
      username: 'newuser',
      email: 'new@example.com',
      role: 0,
      quota: 1,
      cached_quota_used: BigInt(0),
      cached_media_count: 0,
      created_at: now,
      updated_at: now,
      marked_for_deletion: false,
      avatar_data: null,
    });

    const response = await POST(
      new Request('http://localhost/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({
          user: {
            username: 'newuser',
            email: 'new@example.com',
            password: 'StrongPassword!2345',
            password_confirmation: 'StrongPassword!2345',
            role: 0,
            quota,
          },
        }),
      }),
    );

    expect(response.status).toBe(201);
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ quota: quota ?? 0 }),
      }),
    );
  });

  it('updates user as admin', async () => {
    const now = new Date('2024-01-01T00:00:00Z');
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.update.mockResolvedValue({
      id: BigInt(3),
      username: 'updated',
      email: 'updated@example.com',
      role: 0,
      quota: 1,
      cached_quota_used: BigInt(0),
      cached_media_count: 0,
      created_at: now,
      updated_at: now,
      marked_for_deletion: false,
      avatar_data: null,
    });

    const response = await PATCH(
      new Request('http://localhost/api/v1/users/3', {
        method: 'PATCH',
        body: JSON.stringify({ user: { username: 'updated', email: 'updated@example.com' } }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );

    expect(response.status).toBe(200);
  });

  it('rejects demoting the last admin', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.findUnique.mockResolvedValue({ role: 1 });
    prismaMock.user.count.mockResolvedValue(1);

    const response = await PATCH(
      new Request('http://localhost/api/v1/users/1', {
        method: 'PATCH',
        body: JSON.stringify({ user: { role: 0 } }),
      }),
      { params: Promise.resolve({ id: '1' }) },
    );

    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.message).toBe('Cannot demote the last admin.');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejects an invalid user id without updating', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    const response = await PATCH(
      new Request('http://localhost/api/v1/users/abc', {
        method: 'PATCH',
        body: JSON.stringify({ user: { quota: 2 } }),
      }),
      { params: Promise.resolve({ id: 'abc' }) },
    );
    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe('Invalid user id');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejects a username or email already taken by another user', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.findFirst.mockResolvedValue({ id: BigInt(9) });
    const response = await PATCH(
      new Request('http://localhost/api/v1/users/3', {
        method: 'PATCH',
        body: JSON.stringify({ user: { username: 'taken', email: 'taken@example.com' } }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(JSON.stringify(body)).toContain('has already been taken');
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: BigInt(3) } }),
      }),
    );
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('applies role, quota and a hashed password', async () => {
    const now = new Date('2024-01-01T00:00:00Z');
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.findUnique.mockResolvedValue({ role: 0 });
    prismaMock.user.update.mockResolvedValue({
      id: BigInt(3),
      username: 'member',
      email: 'member@example.com',
      role: 1,
      quota: 5,
      cached_quota_used: BigInt(0),
      cached_media_count: 0,
      created_at: now,
      updated_at: now,
      marked_for_deletion: false,
      avatar_data: null,
    });
    const response = await PATCH(
      new Request('http://localhost/api/v1/users/3', {
        method: 'PATCH',
        body: JSON.stringify({
          user: {
            role: 1,
            quota: 5,
            password: 'Str0ng!Pass',
            password_confirmation: 'Str0ng!Pass',
          },
        }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(response.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: BigInt(3) },
      data: { role: 1, quota: 5, password_digest: 'hashed-password' },
    });
    expect(prismaMock.session.deleteMany).toHaveBeenCalledWith({ where: { user_id: BigInt(3) } });
    expect(prismaMock.apiKey.deleteMany).toHaveBeenCalledWith({ where: { user_id: BigInt(3) } });
  });

  it.each([
    [
      'keeps the administrator signed in after changing their own password',
      '1',
      { password: 'Str0ng!Pass', password_confirmation: 'Str0ng!Pass' },
      [[{ where: { user_id: BigInt(1), id: { not: BigInt(10) } } }]],
    ],
    ['signs nobody out when the password stays the same', '3', { quota: 2 }, []],
  ])('%s', async (_label, id, user, expected) => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.update.mockResolvedValue(buildAuth(1).user);
    const response = await PATCH(
      new Request(`http://localhost/api/v1/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ user }),
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(response.status).toBe(200);
    expect(prismaMock.session.deleteMany.mock.calls).toEqual(expected);
    expect(prismaMock.apiKey.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects update for non-admin', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(0));
    const response = await PATCH(
      new Request('http://localhost/api/v1/users/3', {
        method: 'PATCH',
        body: JSON.stringify({ user: { username: 'updated' } }),
      }),
      { params: Promise.resolve({ id: '3' }) },
    );
    expect(response.status).toBe(403);
  });

  it('deletes user as admin', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.count.mockResolvedValue(2);
    prismaMock.user.delete.mockResolvedValue({ id: BigInt(3) });
    const response = await deleteUser(
      new Request('http://localhost/api/v1/users/3/delete', { method: 'DELETE' }),
      {
        params: Promise.resolve({ id: '3' }),
      },
    );
    expect(response.status).toBe(200);
  });

  it('rejects deletion of the last user', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.count.mockResolvedValue(1);
    const response = await deleteUser(
      new Request('http://localhost/api/v1/users/1/delete', { method: 'DELETE' }),
      {
        params: Promise.resolve({ id: '1' }),
      },
    );
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.message).toBe('Cannot delete the last user.');
  });

  it('rejects deletion of the last admin', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    prismaMock.user.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    prismaMock.user.findUnique.mockResolvedValue({ id: BigInt(2), role: 1 });
    const response = await deleteUser(
      new Request('http://localhost/api/v1/users/2/delete', { method: 'DELETE' }),
      {
        params: Promise.resolve({ id: '2' }),
      },
    );
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.message).toBe('Cannot delete the last admin.');
  });

  describe('edge cases', () => {
    const now = new Date('2024-01-01T00:00:00Z');
    const stored = {
      id: BigInt(3),
      username: 'newuser',
      email: 'new@example.com',
      role: 0,
      quota: 0,
      cached_quota_used: BigInt(0),
      cached_media_count: 0,
      created_at: now,
      updated_at: now,
      marked_for_deletion: false,
      avatar_data: null,
    };

    beforeEach(() => {
      authMock.getAuthFromRequest.mockResolvedValue(buildAuth(1));
    });

    it('lists the first page when no page is requested', async () => {
      prismaMock.user.count.mockResolvedValue(0);
      prismaMock.user.findMany.mockResolvedValue([]);
      const response = await GET(new Request('http://localhost/api/v1/users'));
      expect(response.status).toBe(200);
      expect(prismaMock.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0 }));
    });

    it('validates a create body without a user object', async () => {
      const response = await POST(
        new Request('http://localhost/api/v1/users', { method: 'POST', body: '{}' }),
      );
      expect(response.status).toBe(422);
      expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    });

    it('creates a regular user when no role is given', async () => {
      prismaMock.user.create.mockResolvedValue(stored);
      const response = await POST(
        new Request('http://localhost/api/v1/users', {
          method: 'POST',
          body: JSON.stringify({
            user: {
              username: 'newuser',
              email: 'new@example.com',
              password: 'StrongPassword!2345',
              password_confirmation: 'StrongPassword!2345',
            },
          }),
        }),
      );
      expect(response.status).toBe(201);
      expect(prismaMock.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ role: 0 }),
      });
    });

    it('does not look up email ownership when the email is missing', async () => {
      const response = await POST(
        new Request('http://localhost/api/v1/users', {
          method: 'POST',
          body: JSON.stringify({ user: { username: 'newuser' } }),
        }),
      );
      expect(response.status).toBe(422);
      expect(prismaMock.user.findFirst).toHaveBeenCalledTimes(1);
    });

    it('rejects an update without route parameters', async () => {
      const response = await PATCH(
        new Request('http://localhost/api/v1/users/3', { method: 'PATCH', body: '{}' }),
        undefined as never,
      );
      expect(response.status).toBe(400);
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('applies nothing for an update body without a user object', async () => {
      prismaMock.user.update.mockResolvedValue(stored);
      const response = await PATCH(
        new Request('http://localhost/api/v1/users/3', { method: 'PATCH', body: '{}' }),
        { params: Promise.resolve({ id: '3' }) },
      );
      expect(response.status).toBe(200);
      expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: 3n }, data: {} });
    });

    it.each([null, { role: 0 }])(
      'does not count admins when the target %j is not an admin',
      async (target) => {
        prismaMock.user.findUnique.mockResolvedValue(target);
        prismaMock.user.update.mockResolvedValue(stored);
        const response = await PATCH(
          new Request('http://localhost/api/v1/users/3', {
            method: 'PATCH',
            body: JSON.stringify({ user: { role: 0 } }),
          }),
          { params: Promise.resolve({ id: '3' }) },
        );
        expect(response.status).toBe(200);
        expect(prismaMock.user.count).not.toHaveBeenCalled();
        expect(prismaMock.user.update).toHaveBeenCalledWith({
          where: { id: 3n },
          data: { role: 0 },
        });
      },
    );

    it('rejects an unknown role without updating', async () => {
      const response = await PATCH(
        new Request('http://localhost/api/v1/users/3', {
          method: 'PATCH',
          body: JSON.stringify({ user: { role: 'superhero' } }),
        }),
        { params: Promise.resolve({ id: '3' }) },
      );
      expect(response.status).toBe(422);
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['an unauthenticated visitor', null, { params: Promise.resolve({ id: '3' }) }, 401],
      ['a missing route parameter', buildAuth(1), undefined, 400],
      ['a non-admin', buildAuth(0), { params: Promise.resolve({ id: '3' }) }, 403],
    ])('refuses user deletion by %s', async (_label, session, context, status) => {
      authMock.getAuthFromRequest.mockResolvedValue(session);
      const response = await deleteUser(
        new Request('http://localhost/api/v1/users/3/delete', { method: 'DELETE' }),
        context as never,
      );
      expect(response.status).toBe(status);
      expect(prismaMock.user.delete).not.toHaveBeenCalled();
    });

    it('deletes an admin while another admin remains', async () => {
      prismaMock.user.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
      prismaMock.user.findUnique.mockResolvedValue({ role: 1 });
      prismaMock.user.delete.mockResolvedValue({ id: BigInt(2) });
      const response = await deleteUser(
        new Request('http://localhost/api/v1/users/2/delete', { method: 'DELETE' }),
        { params: Promise.resolve({ id: '2' }) },
      );
      expect(response.status).toBe(200);
      expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: 2n } });
    });
  });
});

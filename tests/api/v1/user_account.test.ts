import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DELETE as deleteAccount, PATCH as updateProfile } from '@/app/api/v1/user/route';
import { PATCH as changePassword } from '@/app/api/v1/user/password/route';

const prismaMock = vi.hoisted(() => ({
  user: { findFirst: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  session: { deleteMany: vi.fn() },
  passwordReset: { updateMany: vi.fn() },
  $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
}));

const authMock = vi.hoisted(() => ({ getAuthFromRequest: vi.fn() }));

vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));

const removal = vi.hoisted(() => ({ data: vi.fn(), cookie: vi.fn() }));
vi.mock('@/lib/server/users/purge', () => ({ deleteUserData: removal.data }));
vi.mock('@/lib/server/cookies', () => ({ clearPixbSessionCookie: removal.cookie }));

vi.mock('@/lib/server/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/auth')>('@/lib/server/auth');
  return { ...actual, getAuthFromRequest: authMock.getAuthFromRequest };
});

const CURRENT_PASSWORD = 'Current123!';
const NEW_PASSWORD = 'Brand-new456';
const currentDigest = bcrypt.hashSync(CURRENT_PASSWORD, 4);
const now = new Date('2024-01-01T00:00:00Z');

function buildUser(overrides: Record<string, unknown> = {}) {
  return {
    id: userId,
    username: 'sam',
    email: 'sam@example.com',
    password_digest: currentDigest,
    role: 0,
    quota: 0,
    cached_quota_used: BigInt(0),
    cached_media_count: 0,
    created_at: now,
    updated_at: now,
    marked_for_deletion: false,
    avatar_data: null,
    ...overrides,
  };
}

// The rate limit is keyed on the account, so every test signs in as a new one.
let userId = BigInt(0);
function jsonRequest(path: string, body: unknown, ip = '198.51.100.1') {
  return new Request(`http://localhost/api/v1${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  userId = BigInt(Number(userId) + 1);
  vi.clearAllMocks();
  authMock.getAuthFromRequest.mockResolvedValue({
    user: buildUser(),
    session: { id: BigInt(7) },
    payload: {},
  });
  prismaMock.user.findFirst.mockResolvedValue(null);
  prismaMock.session.deleteMany.mockResolvedValue({ count: 2 });
});

describe('DELETE /api/v1/user', () => {
  const remove = (body: unknown = { current_password: CURRENT_PASSWORD }) =>
    deleteAccount(jsonRequest('/user', body));
  const nothingDeleted = () => {
    expect(removal.data).not.toHaveBeenCalled();
    expect(prismaMock.user.deleteMany).not.toHaveBeenCalled();
    expect(removal.cookie).not.toHaveBeenCalled();
  };

  it('deletes the files and data, then the account, then signs out', async () => {
    const response = await remove({ current_password: CURRENT_PASSWORD, id: '2' });
    expect(response.status).toBe(200);
    expect(removal.data).toHaveBeenCalledExactlyOnceWith(userId);
    expect(prismaMock.user.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { id: userId } });
    const order = [removal.data, prismaMock.user.deleteMany, removal.cookie].map(
      (step) => step.mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('needs a signed-in session', async () => {
    authMock.getAuthFromRequest.mockResolvedValueOnce(null);
    expect((await remove()).status).toBe(401);
    nothingDeleted();
  });

  it('refuses administrators, even with the right password', async () => {
    authMock.getAuthFromRequest.mockResolvedValueOnce({
      user: buildUser({ role: 1 }),
      session: { id: BigInt(7) },
    });
    expect((await remove()).status).toBe(403);
    nothingDeleted();
  });

  it.each([
    ['wrong', { current_password: 'Wrong123!' }],
    ['empty', { current_password: '' }],
    ['missing', {}],
    ['no body', 'nope'],
  ])('keeps everything when the password is %s', async (_case, body) => {
    const response = await remove(body);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ message: 'Invalid credentials.' });
    nothingDeleted();
  });

  it('keeps the account and the session when deleting the data fails, so it can be retried', async () => {
    removal.data.mockRejectedValueOnce(new Error('database down'));
    await remove().then(
      (response) => expect(response.status).toBe(500),
      (error) => expect(error).toHaveProperty('message', 'database down'),
    );
    expect(prismaMock.user.deleteMany).not.toHaveBeenCalled();
    expect(removal.cookie).not.toHaveBeenCalled();
    expect((await remove()).status).toBe(200);
  });
});

describe('PATCH /api/v1/user', () => {
  it('needs a signed-in session', async () => {
    authMock.getAuthFromRequest.mockResolvedValueOnce(null);
    const response = await updateProfile(jsonRequest('/user', { user: { username: 'sammy' } }));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      message: 'Unauthorized',
      code: 'unauthorized',
    });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('changes the name and email and returns the same user shape as GET', async () => {
    prismaMock.user.update.mockResolvedValueOnce(
      buildUser({ username: 'sammy', email: 'sammy@example.com' }),
    );
    const response = await updateProfile(
      jsonRequest('/user', {
        user: { username: 'sammy', email: 'sammy@example.com' },
        current_password: CURRENT_PASSWORD,
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.attributes).toMatchObject({ username: 'sammy', email: 'sammy@example.com' });
    expect(JSON.stringify(body)).not.toContain('password');
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: { username: 'sammy', email: 'sammy@example.com' },
    });
  });

  it('only changes this account, whatever the body claims', async () => {
    prismaMock.user.update.mockResolvedValueOnce(buildUser());
    await updateProfile(
      jsonRequest('/user', {
        user: { id: '2', role: 1, quota: 99, password: 'x', email: 'a@b.co' },
        current_password: CURRENT_PASSWORD,
      }),
    );
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: { email: 'a@b.co' },
    });
  });

  it('returns 422 with the field when the name is taken or invalid', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce({ id: BigInt(2) });
    const taken = await updateProfile(jsonRequest('/user', { user: { username: 'Taken' } }));
    expect(taken.status).toBe(422);
    await expect(taken.json()).resolves.toMatchObject({
      message: 'Validation failed',
      items: { username: ['has already been taken'] },
    });

    const invalid = await updateProfile(
      jsonRequest('/user', {
        user: { email: 'not-an-email' },
        current_password: CURRENT_PASSWORD,
      }),
    );
    expect(invalid.status).toBe(422);
    await expect(invalid.json()).resolves.toMatchObject({ items: { email: ['is invalid'] } });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('saves nothing for a body that is not JSON', async () => {
    prismaMock.user.update.mockResolvedValueOnce(buildUser());
    const response = await updateProfile(jsonRequest('/user', '{not json'));
    expect(response.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: userId }, data: {} });
  });

  it.each([
    ['no current password', {}],
    ['an empty current password', { current_password: '' }],
    ['a wrong current password', { current_password: 'Wrong123!' }],
    ['a non-text current password', { current_password: 123 }],
  ])('refuses a new email with %s and changes nothing', async (_label, extra) => {
    const response = await updateProfile(
      jsonRequest('/user', { user: { username: 'sammy', email: 'new@example.com' }, ...extra }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ message: 'Invalid credentials.' });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('needs no current password to change the name or resend the same email', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');
    prismaMock.user.update.mockResolvedValue(buildUser({ username: 'sammy' }));
    for (const user of [
      { username: 'sammy' },
      { username: 'sammy', email: 'SAM@Example.com' },
      { username: 'sammy', email: '' },
    ]) {
      const response = await updateProfile(jsonRequest('/user', { user }));
      expect(response.status).toBe(200);
    }
    expect(compare).not.toHaveBeenCalled();
    compare.mockRestore();
  });

  it('shares the five tries with the password endpoint', async () => {
    const wrong = { current_password: 'Wrong123!' };
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await changePassword(jsonRequest('/user/password', wrong));
      expect(response.status).toBe(403);
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await updateProfile(
        jsonRequest('/user', { user: { email: 'new@example.com' }, ...wrong }),
      );
      expect(response.status).toBe(403);
    }
    const blocked = await updateProfile(
      jsonRequest('/user', {
        user: { email: 'new@example.com' },
        current_password: CURRENT_PASSWORD,
      }),
    );
    expect(blocked.status).toBe(429);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/v1/user/password', () => {
  const validBody = {
    current_password: CURRENT_PASSWORD,
    password: NEW_PASSWORD,
    password_confirmation: NEW_PASSWORD,
  };

  it('needs a signed-in session', async () => {
    authMock.getAuthFromRequest.mockResolvedValueOnce(null);
    const response = await changePassword(jsonRequest('/user/password', validBody));
    expect(response.status).toBe(401);
  });

  it('changes the password, keeps this session and ends the others', async () => {
    prismaMock.user.update.mockImplementationOnce(async ({ data }) =>
      buildUser({ password_digest: data.password_digest }),
    );
    const response = await changePassword(jsonRequest('/user/password', validBody));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.attributes.username).toBe('sam');
    expect(JSON.stringify(body)).not.toContain('password');

    const savedDigest = prismaMock.user.update.mock.calls[0][0].data.password_digest as string;
    expect(savedDigest.startsWith('$2')).toBe(true);
    expect(bcrypt.getRounds(savedDigest)).toBe(12);
    await expect(bcrypt.compare(NEW_PASSWORD, savedDigest)).resolves.toBe(true);
    expect(prismaMock.session.deleteMany).toHaveBeenCalledWith({
      where: { user_id: userId, id: { not: BigInt(7) } },
    });
  });

  it('takes spaces and accents, in the current password and the new one', async () => {
    const current = 'Mon \u00e9t\u00e9 4 pattes!';
    const next = 'my Pug sleeps 14 hours \u00e0 la mer!';
    authMock.getAuthFromRequest.mockResolvedValue({
      user: buildUser({ password_digest: bcrypt.hashSync(current, 4) }),
      session: { id: BigInt(7) },
    });
    prismaMock.user.update.mockImplementationOnce(async ({ data }) =>
      buildUser({ password_digest: data.password_digest }),
    );
    const response = await changePassword(
      jsonRequest('/user/password', {
        current_password: current.normalize('NFD'),
        password: next,
        password_confirmation: next,
      }),
    );
    expect(response.status).toBe(200);
    const savedDigest = prismaMock.user.update.mock.calls[0][0].data.password_digest as string;
    expect(bcrypt.compareSync(next, savedDigest)).toBe(true);
  });

  it.each([
    ['a wrong current password', { ...validBody, current_password: 'Wrong123!' }],
    ['a missing current password', { password: NEW_PASSWORD, password_confirmation: NEW_PASSWORD }],
    ['an empty current password', { ...validBody, current_password: '' }],
    ['a non-text current password', { ...validBody, current_password: 123 }],
  ])('refuses %s with 403 and changes nothing', async (_label, body) => {
    const response = await changePassword(jsonRequest('/user/password', body));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ message: 'Invalid credentials.' });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.session.deleteMany).not.toHaveBeenCalled();
  });

  it('checks the current password before reporting problems with the new one', async () => {
    const response = await changePassword(
      jsonRequest('/user/password', { current_password: 'Wrong123!', password: 'weak' }),
    );
    expect(response.status).toBe(403);
  });

  it('returns 422 for a missing, weak or unmatched new password', async () => {
    const missing = await changePassword(
      jsonRequest('/user/password', { current_password: CURRENT_PASSWORD }),
    );
    expect(missing.status).toBe(422);
    await expect(missing.json()).resolves.toMatchObject({ items: { password: ['is invalid'] } });

    const weak = await changePassword(
      jsonRequest('/user/password', {
        ...validBody,
        password: 'weak',
        password_confirmation: 'weak',
      }),
    );
    await expect(weak.json()).resolves.toMatchObject({ items: { password: ['is invalid'] } });

    const unmatched = await changePassword(
      jsonRequest('/user/password', { ...validBody, password_confirmation: 'Other456!' }),
    );
    await expect(unmatched.json()).resolves.toMatchObject({
      items: { password_confirmation: ['does not match'] },
    });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('allows five tries per account in 15 minutes, whatever address they claim', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');
    const wrong = { ...validBody, current_password: 'Wrong123!' };
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await changePassword(
        jsonRequest('/user/password', wrong, `203.0.113.${attempt}`),
      );
      expect(response.status).toBe(403);
    }
    compare.mockClear();
    const blocked = await changePassword(jsonRequest('/user/password', validBody, '203.0.113.99'));
    expect(blocked.status).toBe(429);
    expect(compare).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();

    // Another account is not held back by this one's tries.
    authMock.getAuthFromRequest.mockResolvedValueOnce({
      user: buildUser({ id: BigInt(Number(userId) + 1000) }),
      session: { id: BigInt(8) },
      payload: {},
    });
    const otherAccount = await changePassword(jsonRequest('/user/password', wrong));
    expect(otherAccount.status).toBe(403);
    compare.mockRestore();
  });
});

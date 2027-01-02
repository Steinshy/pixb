import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { changeOwnPassword, updateOwnProfile } from '@/lib/server/users/account';

const prismaMock = vi.hoisted(() => ({
  user: { findFirst: vi.fn(), update: vi.fn() },
  session: { deleteMany: vi.fn() },
  passwordReset: { updateMany: vi.fn() },
  apiKey: { deleteMany: vi.fn() },
  $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
}));

vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));

// No meta: the pg adapter does not reliably name the violated index.
const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

describe('updateOwnProfile', () => {
  const user = { id: BigInt(1), username: 'sam', email: 'sam@example.com' };

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.update.mockResolvedValue(user);
  });

  it('saves a new username and email', async () => {
    await expect(
      updateOwnProfile(BigInt(1), { username: 'sam_2', email: 'sam2@example.com' }),
    ).resolves.toEqual({ user });
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: { username: 'sam_2', id: { not: BigInt(1) } },
      select: { id: true },
    });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: BigInt(1) },
      data: { username: 'sam_2', email: 'sam2@example.com' },
    });
  });

  it('keeps omitted, null and empty fields unchanged', async () => {
    await updateOwnProfile(BigInt(1), { username: '', email: null });
    await updateOwnProfile(BigInt(1), undefined);
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.user.update).toHaveBeenNthCalledWith(1, {
      where: { id: BigInt(1) },
      data: {},
    });
    expect(prismaMock.user.update).toHaveBeenNthCalledWith(2, {
      where: { id: BigInt(1) },
      data: {},
    });
  });

  it('rejects invalid and non-text values without touching the database', async () => {
    await expect(updateOwnProfile(BigInt(1), { username: 'a b', email: 'nope' })).resolves.toEqual({
      errors: { username: ['is invalid'], email: ['is invalid'] },
    });
    await expect(
      updateOwnProfile(BigInt(1), { username: 12345, email: { at: 'x' } }),
    ).resolves.toEqual({ errors: { username: ['is invalid'], email: ['is invalid'] } });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('reports a name or email another account already uses', async () => {
    prismaMock.user.findFirst
      .mockResolvedValueOnce({ id: BigInt(2) })
      .mockResolvedValueOnce({ id: BigInt(3) });
    await expect(
      updateOwnProfile(BigInt(1), { username: 'Taken', email: 'TAKEN@example.com' }),
    ).resolves.toEqual({
      errors: { username: ['has already been taken'], email: ['has already been taken'] },
    });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('turns a race lost on the unique index into "has already been taken"', async () => {
    // The first look finds the email free; another account claims it before the write lands.
    prismaMock.user.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: BigInt(2) });
    prismaMock.user.update.mockRejectedValueOnce(uniqueViolation());
    await expect(
      updateOwnProfile(BigInt(1), { username: 'racer', email: 'race@example.com' }),
    ).resolves.toEqual({ errors: { email: ['has already been taken'] } });
  });

  it('rethrows other database failures', async () => {
    // A unique violation that a second look cannot explain is not hidden.
    const unrelated = uniqueViolation();
    prismaMock.user.update.mockRejectedValueOnce(unrelated);
    await expect(updateOwnProfile(BigInt(1), { username: 'sam_3' })).rejects.toBe(unrelated);
    const down = new Error('database down');
    prismaMock.user.update.mockRejectedValueOnce(down);
    await expect(updateOwnProfile(BigInt(1), { username: 'sam_3' })).rejects.toBe(down);
  });
});

describe('changeOwnPassword', () => {
  const user = { id: BigInt(1) };

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.update.mockResolvedValue(user);
    prismaMock.session.deleteMany.mockResolvedValue({ count: 2 });
    vi.spyOn(bcrypt, 'hash').mockResolvedValue('new-hash' as never);
  });

  it('hashes the new password and ends every other session together', async () => {
    await expect(
      changeOwnPassword(BigInt(1), BigInt(7), {
        password: 'Valid123!',
        password_confirmation: 'Valid123!',
      }),
    ).resolves.toEqual({ user });
    expect(bcrypt.hash).toHaveBeenCalledWith('Valid123!', 12);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: BigInt(1) },
      data: { password_digest: 'new-hash' },
    });
    expect(prismaMock.session.deleteMany).toHaveBeenCalledWith({
      where: { user_id: BigInt(1), id: { not: BigInt(7) } },
    });
    // Scripts using their keys go on working.
    expect(prismaMock.apiKey.deleteMany).not.toHaveBeenCalled();
  });

  // Regression: a missing password used to pass validation and be saved as the text "undefined".
  it.each([undefined, null, {}, { password: '' }, { password: 42, password_confirmation: 42 }])(
    'refuses a missing or non-text password (%o)',
    async (input) => {
      await expect(changeOwnPassword(BigInt(1), BigInt(7), input as never)).resolves.toMatchObject({
        errors: { password: ['is invalid'] },
      });
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    },
  );

  it('refuses a weak password or a confirmation that does not match', async () => {
    await expect(
      changeOwnPassword(BigInt(1), BigInt(7), { password: 'weak', password_confirmation: 'weak' }),
    ).resolves.toEqual({ errors: { password: ['is invalid'] } });
    await expect(
      changeOwnPassword(BigInt(1), BigInt(7), {
        password: 'Valid123!',
        password_confirmation: 'Valid124!',
      }),
    ).resolves.toEqual({ errors: { password_confirmation: ['does not match'] } });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

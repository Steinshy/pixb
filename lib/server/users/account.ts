import { Prisma, type User } from '@prisma/client';

import { hashPassword } from '@/lib/server/passwords';
import { prisma } from '@/lib/db/prisma';
import { validateUserUpdate } from '@/lib/server/users/validation';

type FieldErrors = Record<string, string[]>;
type IdentityInput = { username?: unknown; email?: unknown };
type PasswordInput = { password?: unknown; password_confirmation?: unknown };
type AccountResult = { user: User; errors?: never } | { user?: never; errors: FieldErrors };

const TAKEN = ['has already been taken'];
const IDENTITY_FIELDS = ['username', 'email'] as const;

const asOptionalString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** Adds "has already been taken" for each username or email another account already uses. */
export async function addTakenIdentityErrors(
  errors: FieldErrors,
  input: { username?: string; email?: string },
  excludeId: bigint,
): Promise<FieldErrors> {
  for (const field of IDENTITY_FIELDS) {
    const value = input[field];
    if (!value) continue;
    const existing = await prisma.user.findFirst({
      // The columns are citext, so plain equality ignores letter case; `mode: 'insensitive'` would
      // read `_` and `%` as wildcards.
      where: { [field]: value, id: { not: excludeId } },
      select: { id: true },
    });
    if (existing) errors[field] = TAKEN;
  }
  return errors;
}

/** Changes the signed-in person's own username and/or email; empty or omitted fields are kept. */
export async function updateOwnProfile(
  userId: bigint,
  input: IdentityInput | null | undefined,
): Promise<AccountResult> {
  const raw = input ?? {};
  const username = asOptionalString(raw.username);
  const email = asOptionalString(raw.email);
  const errors = validateUserUpdate({ username, email });
  for (const field of IDENTITY_FIELDS) {
    if (raw[field] !== undefined && raw[field] !== null && typeof raw[field] !== 'string') {
      errors[field] = ['is invalid'];
    }
  }
  if (Object.keys(errors).length === 0) {
    await addTakenIdentityErrors(errors, { username, email }, userId);
  }
  if (Object.keys(errors).length > 0) return { errors };

  const data: { username?: string; email?: string } = {};
  if (username) data.username = username;
  if (email) data.email = email;

  try {
    return { user: await prisma.user.update({ where: { id: userId }, data }) };
  } catch (error) {
    // The citext unique indexes catch a name or email claimed between the check and the write.
    // The pg adapter does not reliably say which index, so look again.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const taken = await addTakenIdentityErrors({}, data, userId);
      if (Object.keys(taken).length > 0) return { errors: taken };
    }
    throw error;
  }
}

/**
 * What a new password ends, in the same transaction: whoever was signed in with the old one, and
 * reset links that were sent but not used.
 *
 * People changing their own password pass `keepSessionId`: they stay signed in there, and keep
 * their API keys so scripts go on working. Without it the password is being reset, which gives the
 * account back to its owner, so the API keys end too.
 */
export const retireOldAccess = (
  client: Pick<Prisma.TransactionClient, 'session' | 'passwordReset' | 'apiKey'>,
  userId: bigint,
  keepSessionId?: bigint,
) => [
  client.session.deleteMany({
    where: { user_id: userId, ...(keepSessionId && { id: { not: keepSessionId } }) },
  }),
  client.passwordReset.updateMany({
    where: { user_id: userId, used: false },
    data: { used: true, used_at: new Date() },
  }),
  ...(keepSessionId ? [] : [client.apiKey.deleteMany({ where: { user_id: userId } })]),
];

/** Sets one's own new password and signs out every other session in the same transaction. */
export async function changeOwnPassword(
  userId: bigint,
  keepSessionId: bigint,
  input: PasswordInput | null | undefined,
): Promise<AccountResult> {
  const password = asOptionalString(input?.password) ?? '';
  const password_confirmation = asOptionalString(input?.password_confirmation);
  const errors = validateUserUpdate({ password, password_confirmation });
  // validateUserUpdate treats a missing password as "unchanged"; here it is required.
  if (!password) errors.password = ['is invalid'];
  if (Object.keys(errors).length > 0) return { errors };

  const passwordDigest = await hashPassword(password);
  const [user] = await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { password_digest: passwordDigest } }),
    ...retireOldAccess(prisma, userId, keepSessionId),
  ]);
  return { user };
}

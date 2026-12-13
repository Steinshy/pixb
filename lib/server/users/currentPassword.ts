import bcrypt from 'bcryptjs';
import type { User } from '@prisma/client';

import { jsonError } from '@/lib/server/api';
import { checkRateLimit, rateLimitResponse } from '@/lib/server/rateLimit';

/**
 * API changes that could hand the account to someone else (password, email) ask for the
 * current password: a stolen session alone must not be enough. Returns the refusal, or null.
 *
 * Every endpoint shares one count, keyed on the account: a client can rotate x-forwarded-for
 * to dodge an address-based limit.
 */
export async function refuseWithoutCurrentPassword(
  user: Pick<User, 'id' | 'password_digest'>,
  candidate: unknown,
): Promise<Response | null> {
  if (!checkRateLimit(`current-password:${user.id}`, { maxAttempts: 5 })) {
    return rateLimitResponse();
  }
  const verified =
    typeof candidate === 'string' &&
    candidate.length > 0 &&
    (await bcrypt.compare(candidate, user.password_digest));
  return verified ? null : jsonError('Invalid credentials.', 403);
}

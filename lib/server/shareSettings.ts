import { LibraryError } from '@/lib/server/library';
import { hashPassword } from '@/lib/server/passwords';
import { SHARE_PASSWORD_MAX_LENGTH } from '@/lib/server/shareUnlock';

/** Reads a link's new password and expiry. A setting left out stays `undefined`: unchanged. */
export async function parseShareSettings(input: { expiresAt?: unknown; password?: unknown }) {
  let expiresAt: Date | null | undefined;
  if (Object.hasOwn(input, 'expiresAt')) {
    if (input.expiresAt === null) expiresAt = null;
    else if (typeof input.expiresAt === 'string') {
      expiresAt = new Date(input.expiresAt);
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())
        throw new LibraryError('invalidInput', 422);
    } else throw new LibraryError('invalidInput', 422);
  }
  let passwordDigest: string | null | undefined;
  if (Object.hasOwn(input, 'password')) {
    if (input.password === null) passwordDigest = null;
    else if (
      typeof input.password === 'string' &&
      input.password.length > 0 &&
      input.password.length <= SHARE_PASSWORD_MAX_LENGTH
    )
      passwordDigest = await hashPassword(input.password, 10);
    else throw new LibraryError('invalidInput', 422);
  }
  return { expiresAt, passwordDigest };
}

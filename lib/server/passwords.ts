import bcrypt from 'bcryptjs';

/**
 * The same "é" can arrive as one character or as "e" plus an accent, depending on the device.
 * Both are brought to one form, so a password works wherever it is typed.
 */
const canonical = (password: string) => password.normalize('NFC');

/**
 * The bcrypt cost of every account password. One cost for all: a cheaper one would answer a wrong
 * password sooner, and tell that the account exists.
 */
const ACCOUNT_PASSWORD_COST = 12;

/** A hash of a random value nobody kept, at the same cost, for checking a password with no account. */
export const NO_ACCOUNT_DIGEST = '$2b$12$Td4zkEGNWSQzVnQnmhYCiOGmetzgNj/rRWmGj6o8Ha9flDqKcLR.K';

export const hashPassword = (password: string, rounds = ACCOUNT_PASSWORD_COST): Promise<string> =>
  bcrypt.hash(canonical(password), rounds);

export async function verifyPassword(password: string, digest: string): Promise<boolean> {
  const normalized = canonical(password);
  if (await bcrypt.compare(normalized, digest)) return true;
  // Digests saved before passwords were normalized hold the characters exactly as sent.
  return normalized !== password && bcrypt.compare(password, digest);
}

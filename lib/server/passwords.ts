import bcrypt from 'bcryptjs';

/**
 * The same "é" can arrive as one character or as "e" plus an accent, depending on the device.
 * Both are brought to one form, so a password works wherever it is typed.
 */
const canonical = (password: string) => password.normalize('NFC');

export const hashPassword = (password: string, rounds: number): Promise<string> =>
  bcrypt.hash(canonical(password), rounds);

export async function verifyPassword(password: string, digest: string): Promise<boolean> {
  const normalized = canonical(password);
  if (await bcrypt.compare(normalized, digest)) return true;
  // Digests saved before passwords were normalized hold the characters exactly as sent.
  return normalized !== password && bcrypt.compare(password, digest);
}

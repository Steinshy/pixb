import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { NO_ACCOUNT_DIGEST, hashPassword, verifyPassword } from '@/lib/server/passwords';

// The same visible password, with "é" as one character and as "e" plus an accent.
const composed = 'Mon \u00e9t\u00e9 4 pattes!';
const decomposed = 'Mon e\u0301te\u0301 4 pattes!';

describe('password hashing', () => {
  it.each([
    ['one character', composed],
    ['a letter plus an accent', decomposed],
  ])('accepts both forms of an accent when it was set as %s', async (_, set) => {
    const digest = await hashPassword(set, 4);
    expect(bcrypt.getRounds(digest)).toBe(4);
    expect(await verifyPassword(composed, digest)).toBe(true);
    expect(await verifyPassword(decomposed, digest)).toBe(true);
    expect(await verifyPassword('Mon ete 4 pattes!', digest)).toBe(false);
    expect(await verifyPassword(` ${composed}`, digest)).toBe(false);
  });

  // A malformed or cheaper hash would answer sooner than a real one.
  it('checks a missing account against a whole hash of the same cost', async () => {
    expect(NO_ACCOUNT_DIGEST).toMatch(/^\$2b\$12\$[./A-Za-z0-9]{53}$/);
    const digest = await hashPassword(composed);
    expect(bcrypt.getRounds(digest)).toBe(bcrypt.getRounds(NO_ACCOUNT_DIGEST));
  });

  it('still opens digests saved before passwords were normalized', async () => {
    const digest = await bcrypt.hash(decomposed, 4);
    expect(await verifyPassword(decomposed, digest)).toBe(true);
    const plain = await bcrypt.hash('Valid123!', 4);
    expect(await verifyPassword('Valid123!', plain)).toBe(true);
    expect(await verifyPassword('Valid123?', plain)).toBe(false);
  });
});

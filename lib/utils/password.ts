const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const NUMBERS = '0123456789';
const SPECIAL = '!@#$%^&*()_+-=[]{}|;:,.<>?';

/**
 * An unpredictable whole number from 0 up to, but not including, `limit` (at most 256).
 * getRandomValues also works over plain HTTP, where many home servers run.
 */
function randomBelow(limit: number): number {
  // Bytes past the last full multiple are drawn again, so every result is equally likely.
  const usable = 256 - (256 % limit);
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte);
  while (byte[0] >= usable);
  return byte[0] % limit;
}

const pick = (characters: string) => characters[randomBelow(characters.length)];

/** Kept separate from toast/upload helpers so password fields load no menu UI. */
export const generatePassword = (length: number = 16): string => {
  const characters = [UPPERCASE, LOWERCASE, NUMBERS, SPECIAL].map(pick);
  const all = UPPERCASE + LOWERCASE + NUMBERS + SPECIAL;
  while (characters.length < length) characters.push(pick(all));
  // Fisher–Yates, so the four guaranteed kinds can land anywhere.
  for (let i = characters.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [characters[i], characters[j]] = [characters[j], characters[i]];
  }
  return characters.join('');
};

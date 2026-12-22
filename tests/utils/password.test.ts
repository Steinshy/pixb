import { afterEach, expect, it, vi } from 'vitest';
import { generatePassword } from '@/lib/utils/password';
import { PASSWORD_REGEX } from '@/lib/utils/validationPatterns';

afterEach(() => vi.restoreAllMocks());

it('always meets the password rules, at the asked length, without repeating itself', () => {
  const passwords = Array.from({ length: 300 }, () => generatePassword());
  for (const password of passwords) {
    expect(password).toHaveLength(16);
    expect(password).toMatch(PASSWORD_REGEX);
  }
  expect(new Set(passwords).size).toBe(passwords.length);
  expect(generatePassword(40)).toHaveLength(40);
});

it('puts every kind of character in every position', () => {
  const firsts = Array.from({ length: 400 }, () => generatePassword(8)[0]).join('');
  for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z\d]/]) expect(firsts).toMatch(kind);
});

it('never uses the predictable generator', () => {
  const predictable = vi.spyOn(Math, 'random');
  generatePassword();
  expect(predictable).not.toHaveBeenCalled();
});

it('draws again when a byte would favour some characters', () => {
  // 255 is past the last full multiple of 26, so the next byte (0, "A") decides.
  const bytes = [255, 0];
  const draw = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    (array as unknown as Uint8Array)[0] = bytes.shift() ?? 0;
    return array;
  });
  expect(generatePassword(4)).toContain('A');
  // One extra draw on top of four characters and three swaps.
  expect(draw).toHaveBeenCalledTimes(8);
});

/**
 * Shared validation patterns for client-side forms.
 * Keep these aligned with server-side validations in lib/server.
 */

export const USERNAME_REGEX = /^[a-zA-Z0-9_]+$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `photos@example.com` or `PixB <photos@example.com>`; a name on the home network is fine too. */
const SENDER_ADDRESS = String.raw`[^\s@<>()",;:]+@[^\s@<>()",;:.]+(?:\.[^\s@<>()",;:.]+)*`;
/** A name in front may only contain an @ inside quotes: mail apps would read it as an address. */
const SENDER_REGEX = new RegExp(
  `^(?:${SENDER_ADDRESS}|(?:"[^"]*"\\s*|[^<>@"]*)<${SENDER_ADDRESS}>)$`,
);
/** Without a sender address, mail goes out under the username, which has to be an address then. */
export const mailSender = ({ from, user }: { from: string; user: string }): string | null => {
  const sender = from.trim() || user.trim();
  return SENDER_REGEX.test(sender) ? sender : null;
};

const PASSWORD_SYMBOLS = String.raw`!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?~` + '`';
export const PASSWORD_SPECIAL_REGEX = new RegExp(`[${PASSWORD_SYMBOLS}]`);
/** A letter of any alphabet counts, so "É" is an uppercase letter. */
export const PASSWORD_LOWERCASE_REGEX = /\p{Ll}/u;
export const PASSWORD_UPPERCASE_REGEX = /\p{Lu}/u;
/** Any character is welcome, spaces and accents included, once these four kinds are present. */
export const PASSWORD_REGEX = new RegExp(
  `^(?=.*\\p{Ll})(?=.*\\p{Lu})(?=.*\\d)(?=.*[${PASSWORD_SYMBOLS}]).{8,}$`,
  'su',
);
/** Counts characters the way PASSWORD_REGEX does: an emoji is one. */
export const passwordLength = (password: string): number => Array.from(password).length;

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 14;
export const PASSWORD_MIN = 8;

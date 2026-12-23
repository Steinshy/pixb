import crypto from 'node:crypto';
import { verifyPassword } from '@/lib/server/passwords';

// Opening a password-protected link leaves a signed cookie, so its files load without asking again.
const TOKEN_VERSION = 'v2';
const UNLOCK_MS = 30 * 24 * 60 * 60 * 1000;
export const SHARE_PASSWORD_MAX_LENGTH = 128;

export type UnlockResult =
  | { state: 'unlocked'; token: string; expiresAt: Date }
  | { state: 'invalid' }
  | { state: 'expired' }
  | { state: 'notFound' };

/** What guards a link, whether it opens a file or a collection. */
export type ShareGate = { uid: string; password_digest: string | null; expires_at: Date | null };

function unlockSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required for share unlock cookies');
  return secret;
}

export function cookieFromRequest(request: Request | undefined, name: string): string | null {
  for (const part of request?.headers.get('cookie')?.split(';') ?? []) {
    const [rawName, ...rawValue] = part.trim().split('=');
    if (rawName !== name) continue;
    try {
      return decodeURIComponent(rawValue.join('='));
    } catch {
      return null;
    }
  }
  return null;
}

// An unlock is bound to the stored password hash. Every new password (even the same one) gets a
// fresh bcrypt salt, so changing or removing it retires earlier unlocks with nothing to remember.
function unlockSignature(uid: string, passwordDigest: string, expiresAtSeconds: number): string {
  return crypto
    .createHmac('sha256', unlockSecret())
    .update(`${TOKEN_VERSION}.${uid}.${passwordDigest}.${expiresAtSeconds}`)
    .digest('base64url');
}

export function createUnlockToken(
  uid: string,
  passwordDigest: string,
  expiresAt = new Date(Date.now() + UNLOCK_MS),
): string {
  const seconds = Math.floor(expiresAt.getTime() / 1000);
  return `${TOKEN_VERSION}.${seconds}.${unlockSignature(uid, passwordDigest, seconds)}`;
}

function hasValidUnlock(uid: string, passwordDigest: string, token?: string | null): boolean {
  if (!token) return false;
  const [version, rawExpiration, signature, ...rest] = token.split('.');
  if (rest.length || version !== TOKEN_VERSION || !/^\d+$/.test(rawExpiration)) return false;
  const seconds = Number(rawExpiration);
  if (!Number.isSafeInteger(seconds) || seconds <= Math.floor(Date.now() / 1000)) return false;
  const actual = Buffer.from(signature ?? '');
  const expected = Buffer.from(unlockSignature(uid, passwordDigest, seconds));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

const isExpired = (gate: ShareGate) =>
  Boolean(gate.expires_at && gate.expires_at.getTime() <= Date.now());

/** Whether this visitor gets through, and what stands in the way otherwise. */
export function gateState(
  gate: ShareGate,
  token?: string | null,
): 'open' | 'expired' | 'passwordRequired' {
  if (isExpired(gate)) return 'expired';
  return !gate.password_digest || hasValidUnlock(gate.uid, gate.password_digest, token)
    ? 'open'
    : 'passwordRequired';
}

/** Checks a visitor's password. The unlock never outlives the link. */
export async function unlockShare(
  password: unknown,
  findGate: () => Promise<ShareGate | null>,
): Promise<UnlockResult> {
  if (
    typeof password !== 'string' ||
    password.length < 1 ||
    password.length > SHARE_PASSWORD_MAX_LENGTH
  )
    return { state: 'invalid' };
  const gate = await findGate();
  if (!gate) return { state: 'notFound' };
  if (isExpired(gate)) return { state: 'expired' };
  if (!gate.password_digest || !(await verifyPassword(password, gate.password_digest)))
    return { state: 'invalid' };
  const maximum = new Date(Date.now() + UNLOCK_MS);
  const expiresAt = gate.expires_at && gate.expires_at < maximum ? gate.expires_at : maximum;
  return {
    state: 'unlocked',
    token: createUnlockToken(gate.uid, gate.password_digest, expiresAt),
    expiresAt,
  };
}

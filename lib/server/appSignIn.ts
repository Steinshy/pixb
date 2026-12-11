import crypto from 'crypto';

import { hashToken } from '@/lib/server/auth';

// Signing in to the phone app through the browser. The app keeps a secret verifier and opens the
// sign-in page with its SHA-256 (the challenge). The browser hands back a one-time code, which is
// worthless without the verifier, so another app that intercepts the link can't use it.

const CODE_LIFETIME_MS = 60_000;

export type AppSignInGrant = { sessionId: bigint; userId: bigint };
type PendingCode = AppSignInGrant & { challenge: string; expiresAt: number };

// Kept in memory on purpose: PixB runs as one process and a code lives for a minute, so a restart
// only means tapping the button again. On globalThis because routes may load this module twice.
// Never grows past one code per user.
const shared = globalThis as typeof globalThis & { pixbAppSignInCodes?: Map<string, PendingCode> };
const codes = (shared.pixbAppSignInCodes ??= new Map());

export const isAppChallenge = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{43}$/.test(value);
export const isAppState = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{16,128}$/.test(value);

export function issueAppSignInCode(grant: AppSignInGrant, challenge: string): string {
  const now = Date.now();
  for (const [key, pending] of codes)
    if (pending.userId === grant.userId || pending.expiresAt <= now) codes.delete(key);

  const code = crypto.randomBytes(32).toString('base64url');
  codes.set(hashToken(code), { ...grant, challenge, expiresAt: now + CODE_LIFETIME_MS });
  return code;
}

/** Spends the code whatever the outcome: a wrong verifier means someone else is holding it. */
export function redeemAppSignInCode(code: string, verifier: string): AppSignInGrant | null {
  const key = hashToken(code);
  const pending = codes.get(key);
  codes.delete(key);
  if (!pending || pending.expiresAt <= Date.now()) return null;

  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  if (challenge !== pending.challenge) return null;
  return { sessionId: pending.sessionId, userId: pending.userId };
}

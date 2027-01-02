import { isIP } from 'node:net';
import { NextResponse } from 'next/server';
import { clientIpFrom } from '@/lib/server/clientIp';

const isDev = process.env.NODE_ENV === 'development';

// In-memory store as primary (fast, works single-instance)
// Falls back gracefully — no Redis dependency
interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();

const CLEANUP_INTERVAL = 60_000;
let lastCleanup = Date.now();

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;
  for (const [key, entry] of store) {
    if (entry.resetAt <= now) store.delete(key);
  }
}

export function checkRateLimit(
  key: string,
  { maxAttempts = 5, windowMs = 15 * 60 * 1000 }: { maxAttempts?: number; windowMs?: number } = {},
): boolean {
  // Still enforce rate limiting in dev, but with higher limits
  const effectiveMax = isDev ? maxAttempts * 10 : maxAttempts;
  cleanup();
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  entry.count++;
  if (entry.count > effectiveMax) {
    return false;
  }
  return true;
}

export function rateLimitResponse() {
  return NextResponse.json(
    { message: 'Too many requests. Please try again later.' },
    { status: 429 },
  );
}

/** One connection owns a whole IPv6 /64, so all of its addresses count as one visitor. */
function network(address: string): string {
  if (isIP(address) !== 6) return address;
  // The URL parser writes every spelling of an address the same way; it takes no zone id.
  const canonical = new URL(`http://[${address.split('%')[0]}]`).hostname.slice(1, -1);
  // An IPv4 address written the IPv6 way stays one address.
  if (canonical.startsWith('::ffff:')) return canonical;
  const [head, tail] = canonical.split('::').map((part) => part.split(':').filter(Boolean));
  const zeros = tail ? Array<string>(8 - head.length - tail.length).fill('0') : [];
  return `${[...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(':')}::/64`;
}

/**
 * What limits count a visitor by. On your own network a visitor can choose the address (see
 * clientIp.ts), so sign-in is also limited per account and share passwords per link.
 */
export function getClientIp(request: Request): string {
  return network(clientIpFrom(request.headers) ?? 'unknown');
}

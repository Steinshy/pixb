import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { getAuthFromRequest } from '@/lib/server/auth';
import { jsonError } from '@/lib/server/api';
import { isSetupCompleted } from '@/lib/server/instance';
import { logger } from '@/lib/server/logger';
import { isAdmin } from '@/lib/server/roles';
import { USERNAME_MAX, USERNAME_MIN } from '@/lib/utils/validationPatterns';

// A public demo: DEMO_ACCOUNT names one shared, non-admin account that anyone can open with a
// single click. Every visitor is the same person, so whatever one changes, the next one sees.

/** The demo account's username or email, or null when this instance is not a demo. */
export function demoAccount(): string | null {
  return process.env.DEMO_ACCOUNT?.trim() || null;
}

/**
 * Whether this user's sign-in, security, profile and devices must stay as they were set up.
 * Administrators keep everything, so the person running the demo can still look after it.
 */
export function isDemoLocked(user: { role: number }): boolean {
  return demoAccount() !== null && !isAdmin(user.role);
}

/**
 * Whether this user may neither add nor delete files. A public demo is browse-only unless
 * DEMO_UPLOADS=true, since every visitor sees what another one adds or removes.
 */
export function demoBrowseOnly(user: { role: number }): boolean {
  return isDemoLocked(user) && process.env.DEMO_UPLOADS !== 'true';
}

/** Whether a demo visitor is asking, who gets samples where an administrator gets real data. */
export async function isDemoVisitor(request?: Request): Promise<boolean> {
  if (!demoAccount()) return false;
  const auth = await getAuthFromRequest(request).catch(() => null);
  return Boolean(auth?.user && auth.session && isDemoLocked(auth.user));
}

export function demoLockedResponse(): Response {
  return jsonError('Not available in the demo', 403);
}

/** Where a signed-out visitor is sent: the demo signs them in, then returns them to `next`. */
export function demoEntry(next = '/'): string {
  return next === '/' ? '/demo' : `/demo?next=${encodeURIComponent(next)}`;
}

/** Only a path on this site, never another site or the demo entry itself. */
export function demoDestination(next: string | null): string {
  if (!next?.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  // Read the address the way a browser will, which drops tabs and folds "." and ".." segments.
  const base = 'http://localhost';
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return '/';
  }
  const { origin, pathname, search, hash } = url;
  if (origin !== base || pathname.startsWith('//')) return '/';
  if (pathname === '/demo' || pathname.startsWith('/demo/')) return '/';
  return pathname + search + hash;
}

/** The account visitors open. An administrator is never handed to the public. */
export async function findDemoUser() {
  const login = demoAccount();
  if (!login) return null;
  const user = (await lookUp(login)) ?? (await createDemoUser(login));
  if (user && isAdmin(user.role)) {
    logger.error('DEMO_ACCOUNT names an administrator, so the demo stays closed.');
    return null;
  }
  return user;
}

const lookUp = (login: string) =>
  prisma.user.findFirst({
    where: {
      OR: [{ username: login }, { email: login }],
    },
    orderBy: { id: 'asc' },
  });

const validUsername = (name: string) =>
  name.length >= USERNAME_MIN && name.length <= USERNAME_MAX && /^[a-zA-Z0-9_]+$/.test(name);

/** The username and email a new demo account gets, so that DEMO_ACCOUNT finds it again. */
export function demoIdentity(login: string): { username: string; email: string } | null {
  if (!login.includes('@')) {
    // .invalid can never receive mail, so nothing is ever sent for this account.
    return validUsername(login) ? { username: login, email: `${login}@demo.invalid` } : null;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login)) return null;
  const local = login
    .split('@')[0]
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, USERNAME_MAX);
  return { username: validUsername(local) ? local : 'demo', email: login };
}

/**
 * The first visit makes the account, so whoever runs the demo never has to. Its password is
 * random and never shown: nobody signs in with it, and demo mode keeps it from being changed.
 * Nothing is made before setup, which would hide the setup page and leave no administrator.
 */
async function createDemoUser(login: string) {
  const identity = demoIdentity(login);
  if (!identity) {
    logger.error('DEMO_ACCOUNT must be a username (3 to 14 letters, digits or _) or an email.');
    return null;
  }
  if (!(await isSetupCompleted())) return null;
  try {
    return await prisma.user.create({
      data: {
        ...identity,
        password_digest: await bcrypt.hash(randomBytes(32).toString('base64url'), 12),
        role: 0,
        quota: 1,
      },
    });
  } catch (error) {
    // Two first visits at once: the other one made it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const made = await lookUp(login);
      if (made) return made;
      logger.error('DEMO_ACCOUNT clashes with an existing account; pick another name.');
      return null;
    }
    throw error;
  }
}

/**
 * Share links on a demo only open for signed-in visitors. Anyone can upload there, so links
 * that worked for the whole internet would turn the demo into free public file hosting.
 */
export async function shareLinksOpen(request?: Request): Promise<boolean> {
  if (!demoAccount()) return true;
  const auth = await getAuthFromRequest(request).catch(() => null);
  return Boolean(auth?.user && auth.session);
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ auth: null as unknown, authError: false }));
const prismaMock = vi.hoisted(() => ({
  user: { findFirst: vi.fn(), create: vi.fn() },
  collectionShare: { findUnique: vi.fn(), findFirst: vi.fn() },
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));
const setup = vi.hoisted(() => ({ done: true }));
vi.mock('@/lib/server/instance', () => ({ isSetupCompleted: vi.fn(async () => setup.done) }));
const logger = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/server/logger', () => ({ logger }));
vi.mock('bcryptjs', () => ({
  default: { hash: vi.fn(async (value: string) => `hashed:${value}`) },
}));
vi.mock('@/lib/server/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: vi.fn(async () => {
    if (state.authError) throw new Error('database down');
    return state.auth;
  }),
}));

import {
  demoAccount,
  demoDestination,
  demoEntry,
  demoIdentity,
  demoLockedResponse,
  findDemoUser,
  isDemoLocked,
  isDemoVisitor,
  demoBrowseOnly,
  shareLinksOpen,
} from '@/lib/server/demo';
import { Prisma, type User } from '@prisma/client';
import { serializeUser } from '@/lib/server/serializers/user';
import { authorizeMediaRequestAccess } from '@/lib/server/medias/accessKey';
import {
  canAccessCollectionMedia,
  getPublicCollectionAccess,
  unlockCollection,
} from '@/lib/server/collectionShares';

const UID = 'AbCdEfGhIjKlMnOpQrStUv';
const visitor = { user: { id: 7n, role: 0 }, session: { id: 1n } };

beforeEach(() => {
  vi.clearAllMocks();
  state.auth = null;
  state.authError = false;
  setup.done = true;
  delete process.env.DEMO_ACCOUNT;
});
afterEach(() => {
  delete process.env.DEMO_ACCOUNT;
  delete process.env.DEMO_UPLOADS;
});

describe('demo configuration', () => {
  it('is off when DEMO_ACCOUNT is missing, empty or only spaces', () => {
    expect(demoAccount()).toBeNull();
    process.env.DEMO_ACCOUNT = '';
    expect(demoAccount()).toBeNull();
    process.env.DEMO_ACCOUNT = '   ';
    expect(demoAccount()).toBeNull();
    process.env.DEMO_ACCOUNT = '  demo  ';
    expect(demoAccount()).toBe('demo');
  });

  it('locks regular accounts on a demo, never administrators, and nothing elsewhere', () => {
    expect(isDemoLocked({ role: 0 })).toBe(false);
    process.env.DEMO_ACCOUNT = 'demo';
    expect(isDemoLocked({ role: 0 })).toBe(true);
    expect(isDemoLocked({ role: 1 })).toBe(false);
  });

  it('keeps a demo browse-only unless DEMO_UPLOADS is exactly true', () => {
    process.env.DEMO_UPLOADS = 'false';
    expect(demoBrowseOnly({ role: 0 })).toBe(false);
    process.env.DEMO_ACCOUNT = 'demo';
    delete process.env.DEMO_UPLOADS;
    expect(demoBrowseOnly({ role: 0 })).toBe(true);
    for (const value of ['', 'false', 'yes', 'TRUE', '1']) {
      process.env.DEMO_UPLOADS = value;
      expect(demoBrowseOnly({ role: 0 })).toBe(true);
    }
    process.env.DEMO_UPLOADS = 'true';
    expect(demoBrowseOnly({ role: 0 })).toBe(false);
    delete process.env.DEMO_UPLOADS;
    expect(demoBrowseOnly({ role: 1 })).toBe(false);
  });

  it('shows visitors a small storage limit only while nothing can be added', () => {
    const total = (user: { role?: number; quota?: number } = {}) =>
      serializeUser({ id: 7n, role: 0, quota: 1, created_at: new Date(), ...user } as User, '')
        .attributes.quota.total;
    const gigabyte = 1024 ** 3;
    delete process.env.DEMO_UPLOADS;
    expect(total()).toBe(gigabyte);
    process.env.DEMO_ACCOUNT = 'demo';
    expect(total()).toBe(gigabyte / 4);
    expect(total({ quota: 0 })).toBeNull();
    expect(total({ role: 1 })).toBe(gigabyte);
    // Once visitors can upload, they see the limit their files are really held to.
    process.env.DEMO_UPLOADS = 'true';
    expect(total()).toBe(gigabyte);
    delete process.env.DEMO_UPLOADS;
  });

  it('answers a locked change with a plain forbidden error', async () => {
    const response = demoLockedResponse();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'forbidden' });
  });
});

describe('entering the demo', () => {
  it('returns visitors to the page they asked for', () => {
    expect(demoEntry()).toBe('/demo');
    expect(demoEntry('/')).toBe('/demo');
    expect(demoEntry('/s/a b.jpg')).toBe('/demo?next=%2Fs%2Fa%20b.jpg');
  });

  it('only ever continues to a page on this site', () => {
    expect(demoDestination('/collections/4')).toBe('/collections/4');
    for (const next of [
      null,
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/demo',
      '/demo?next=/',
      '/demo/x',
      '/demo#top',
      '/./demo',
      '/\t/other.example',
      '/\n/other.example',
      '/.//other.example',
      '/x/..//other.example',
      '//[',
      '/\t/[',
    ])
      expect(demoDestination(next)).toBe('/');
  });

  it('continues to the page as a browser reads it', () => {
    expect(demoDestination('/collections/4?page=2#top')).toBe('/collections/4?page=2#top');
    expect(demoDestination('/col\nlections/4')).toBe('/collections/4');
  });
});

describe('finding the demo account', () => {
  it('does not look anything up when this is not a demo', async () => {
    expect(await findDemoUser()).toBeNull();
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('matches the username or email without regard to case', async () => {
    process.env.DEMO_ACCOUNT = 'Demo@Example.com';
    prismaMock.user.findFirst.mockResolvedValue({ id: 5n, role: 0 });
    expect(await findDemoUser()).toEqual({ id: 5n, role: 0 });
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [{ username: 'Demo@Example.com' }, { email: 'Demo@Example.com' }],
      },
      orderBy: { id: 'asc' },
    });
  });

  it('never hands out an administrator, and never makes one in its place', async () => {
    process.env.DEMO_ACCOUNT = 'admin';
    prismaMock.user.findFirst.mockResolvedValue({ id: 1n, role: 1 });
    expect(await findDemoUser()).toBeNull();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

const clash = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

describe('making the demo account', () => {
  it('makes a missing account on the first visit, with a random password nobody knows', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation(async ({ data }) => ({ id: 9n, ...data }));
    const first = await findDemoUser();
    expect(first).toMatchObject({
      id: 9n,
      username: 'demo',
      email: 'demo@demo.invalid',
      role: 0,
      quota: 1,
    });
    const second = await findDemoUser();
    const digests = prismaMock.user.create.mock.calls.map(([{ data }]) => data.password_digest);
    expect(digests[0]).toMatch(/^hashed:[\w-]{43}$/);
    expect(digests[0]).not.toBe(digests[1]);
    expect(second).toMatchObject({ role: 0 });
  });

  it('makes nothing before setup, so the setup page and its administrator come first', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    setup.done = false;
    prismaMock.user.findFirst.mockResolvedValue(null);
    expect(await findDemoUser()).toBeNull();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('refuses a name it could not find again, and says why', async () => {
    process.env.DEMO_ACCOUNT = 'demo user';
    prismaMock.user.findFirst.mockResolvedValue(null);
    expect(await findDemoUser()).toBeNull();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('hands back the account another first visit made at the same moment', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    prismaMock.user.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 4n, role: 0 });
    prismaMock.user.create.mockRejectedValue(clash());
    expect(await findDemoUser()).toEqual({ id: 4n, role: 0 });
  });

  it('stays closed when the name clashes with another account', async () => {
    process.env.DEMO_ACCOUNT = 'demo@example.com';
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockRejectedValue(clash());
    expect(await findDemoUser()).toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('lets any other database failure through', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockRejectedValue(new Error('database down'));
    await expect(findDemoUser()).rejects.toThrow('database down');
  });

  it.each([
    ['demo', { username: 'demo', email: 'demo@demo.invalid' }],
    ['Demo_2', { username: 'Demo_2', email: 'Demo_2@demo.invalid' }],
    ['try.pixb@example.com', { username: 'trypixb', email: 'try.pixb@example.com' }],
    ['a@example.com', { username: 'demo', email: 'a@example.com' }],
    [
      'averyveryverylongname@example.com',
      { username: 'averyveryveryl', email: 'averyveryverylongname@example.com' },
    ],
    ['de', null],
    ['averyveryverylongname', null],
    ['demo-user', null],
    ['demo@nowhere', null],
    ['a@b@c.com', null],
  ])('gives %s the identity %j', (login, identity) => {
    expect(demoIdentity(login)).toEqual(identity);
  });
});

describe('share links on a demo', () => {
  it('stay open everywhere that is not a demo, without reading the session', async () => {
    expect(await shareLinksOpen()).toBe(true);
  });

  it('open only for signed-in visitors on a demo', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    expect(await shareLinksOpen()).toBe(false);
    state.auth = { user: visitor.user, session: null };
    expect(await shareLinksOpen()).toBe(false);
    state.auth = visitor;
    expect(await shareLinksOpen()).toBe(true);
    state.authError = true;
    expect(await shareLinksOpen()).toBe(false);
  });

  it('shows samples only to someone it knows is a demo visitor', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    state.auth = visitor;
    expect(await isDemoVisitor()).toBe(true);
    state.authError = true;
    expect(await isDemoVisitor()).toBe(false);
  });

  it('keep a shared file private from signed-out visitors, but not from the demo', async () => {
    const link = { uid: 'file-uid', share_password_digest: null, share_expires_at: null };
    const shared = { ...link, user_id: 9n, is_shared: true };
    expect((await authorizeMediaRequestAccess(shared)).ok).toBe(true);
    process.env.DEMO_ACCOUNT = 'demo';
    expect(await authorizeMediaRequestAccess(shared)).toMatchObject({ ok: false, status: 404 });
    state.auth = visitor;
    expect((await authorizeMediaRequestAccess(shared)).ok).toBe(true);
    // Owners keep their own unshared files either way.
    state.auth = { user: { id: 9n, role: 0 }, session: { id: 2n } };
    expect(
      await authorizeMediaRequestAccess({ ...link, user_id: 9n, is_shared: false }),
    ).toMatchObject({
      ok: true,
      owns: true,
    });
  });

  it('close shared collections, their unlock and their files to signed-out visitors', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    expect(await getPublicCollectionAccess(UID)).toBeNull();
    expect(await unlockCollection(UID, 'secret')).toEqual({ state: 'notFound' });
    expect(await canAccessCollectionMedia(UID, { id: 1n, user_id: 9n }, false)).toBe(false);
    expect(prismaMock.collectionShare.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.collectionShare.findFirst).not.toHaveBeenCalled();
  });

  it('still look shared collections up for signed-in demo visitors', async () => {
    process.env.DEMO_ACCOUNT = 'demo';
    state.auth = visitor;
    prismaMock.collectionShare.findUnique.mockResolvedValue(null);
    prismaMock.collectionShare.findFirst.mockResolvedValue(null);
    expect(await getPublicCollectionAccess(UID)).toBeNull();
    expect(await canAccessCollectionMedia(UID, { id: 1n, user_id: 9n }, false)).toBe(false);
    expect(prismaMock.collectionShare.findUnique).toHaveBeenCalled();
    expect(prismaMock.collectionShare.findFirst).toHaveBeenCalled();
  });
});

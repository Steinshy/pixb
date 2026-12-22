import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ auth: null as unknown, path: '/' }));
const redirect = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
);
vi.mock('next/navigation', () => ({
  redirect,
  notFound: () => {
    throw new Error('not-found');
  },
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-current-path': state.path }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    media: { findFirst: vi.fn(async () => null) },
    collectionShare: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock('@/lib/server/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: vi.fn(async () => state.auth),
}));
vi.mock('@/lib/server/pageAuth', () => ({ getPageAuth: async () => state.auth }));
vi.mock('@/lib/server/libraryInitialData', () => ({
  getInitialLibraryData: vi.fn(),
  getInitialCollections: vi.fn(),
}));
vi.mock('@/components/shelf/ShelfSettings', () => ({ ShelfSettings: () => <div>settings</div> }));
vi.mock('@/components/shelf/ShelfShell', () => ({ ShelfShell: () => null }));
vi.mock('@/lib/server/serializers/user', () => ({ serializeUser: () => ({}) }));
vi.mock('@/components/shelf/ShelfUploads', () => ({ ShelfUploads: () => null }));
vi.mock('@/components/shelf/OfflineSupport', () => ({ OfflineSupport: () => null }));

const member = {
  user: { id: 7n, role: 0, theme: 'system', username: 'demo' },
  session: { id: 1n },
};
const admin = { user: { id: 1n, role: 1 }, session: { id: 2n } };
const UID = 'AbCdEfGhIjKlMnOpQrStUv';
const props = <T,>(value: T) => ({ params: Promise.resolve(value) });

beforeEach(() => {
  vi.clearAllMocks();
  state.auth = null;
  state.path = '/';
  process.env.DEMO_ACCOUNT = 'demo';
});
afterEach(() => {
  delete process.env.DEMO_ACCOUNT;
  delete process.env.DEMO_UPLOADS;
});

// The props the layout hands to one of its (mocked) children.
function propsOf(node: React.ReactNode, type: unknown): Record<string, unknown> | null {
  if (!React.isValidElement(node)) return null;
  const element = node as React.ReactElement<Record<string, unknown>>;
  if (element.type === type) return element.props;
  for (const child of React.Children.toArray(element.props.children as React.ReactNode)) {
    const found = propsOf(child, type);
    if (found) return found;
  }
  return null;
}

describe('demo pages', () => {
  it('takes signed-out visitors straight into the demo, back to the page they asked for', async () => {
    const { default: MainLayout } = await import('@/app/(main)/layout');
    await expect(MainLayout({ children: null })).rejects.toThrow('redirect:/demo');
    state.path = '/collections';
    await expect(MainLayout({ children: null })).rejects.toThrow(
      'redirect:/demo?next=%2Fcollections',
    );
    delete process.env.DEMO_ACCOUNT;
    await expect(MainLayout({ children: null })).rejects.toThrow('redirect:/login');
    state.auth = member;
    expect(await MainLayout({ children: null })).toBeTruthy();
  });

  it('makes the library browse-only for demo visitors unless the demo allows uploads', async () => {
    const { default: MainLayout } = await import('@/app/(main)/layout');
    const { ShelfUploads } = await import('@/components/shelf/ShelfUploads');
    const readOnly = async () =>
      propsOf((await MainLayout({ children: null })) as React.ReactNode, ShelfUploads)?.readOnly;
    state.auth = member;
    expect(await readOnly()).toBe(true);
    process.env.DEMO_UPLOADS = 'true';
    expect(await readOnly()).toBe(false);
    delete process.env.DEMO_UPLOADS;
    state.auth = { ...admin, user: { ...admin.user, theme: 'system', username: 'owner' } };
    expect(await readOnly()).toBe(false);
    delete process.env.DEMO_ACCOUNT;
    state.auth = member;
    expect(await readOnly()).toBe(false);
  });

  it('shows demo visitors view-only settings, but not administrators', async () => {
    const { default: SettingsPage } = await import('@/app/(main)/settings/page');
    const settings = async () =>
      (await SettingsPage({ searchParams: Promise.resolve({ tab: 'security' }) })).props;
    state.auth = member;
    expect(await settings()).toEqual({ initialTab: 'security', readOnly: true });
    state.auth = admin;
    expect(await settings()).toEqual({ initialTab: 'security', readOnly: false });
    delete process.env.DEMO_ACCOUNT;
    state.auth = member;
    expect(await settings()).toEqual({ initialTab: 'security', readOnly: false });
  });

  it('opens a shared link for a signed-out visitor by entering the demo first', async () => {
    const file = await import('@/app/(recipient)/s/[id]/page');
    const collection = await import('@/app/(recipient)/c/[uid]/page');
    await expect(file.default(props({ id: `${UID}.jpg` }))).rejects.toThrow(
      `redirect:/demo?next=%2Fs%2F${UID}.jpg`,
    );
    await expect(collection.default(props({ uid: UID }))).rejects.toThrow(
      `redirect:/demo?next=%2Fc%2F${UID}`,
    );
    state.auth = member;
    // Signed in, the links are looked up as usual: these ones do not exist.
    await expect(file.default(props({ id: UID }))).rejects.toThrow('not-found');
    await expect(collection.default(props({ uid: UID }))).rejects.toThrow('not-found');
  });
});

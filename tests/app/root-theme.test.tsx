import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import RootLayout from '@/app/layout';

const mocks = vi.hoisted(() => ({ cookies: vi.fn(), auth: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: mocks.cookies }));
vi.mock('next-intl/server', () => ({ getLocale: () => 'en', getMessages: () => ({}) }));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/lib/server/pageAuth', () => ({ getPageAuth: mocks.auth }));
vi.mock('@/lib/server/pageMetadata', () => ({ getSiteMetadata: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { theme: 'dark' } });
});

it.each([
  { cookie: 'light', theme: 'light', background: '#f5f2eb' },
  { cookie: 'dark', theme: 'dark', background: '#0f0f0f' },
  { cookie: undefined, theme: 'dark', background: '#0f0f0f' },
])(
  'paints $theme before hydration when the cookie is $cookie',
  async ({ cookie, theme, background }) => {
    mocks.cookies.mockResolvedValue({
      get: () => (cookie ? { value: cookie } : undefined),
      has: (name: string) => name === 'pixb_session',
    });
    const html = renderToStaticMarkup(await RootLayout({ children: null }));
    expect(html).toContain(`data-theme="${theme}"`);
    expect(html).toContain(`name="theme-color" content="${background}"`);
    expect(html).toContain(`background-color: var(--page, ${background})`);
    expect(html).not.toContain('matchMedia');
    expect(mocks.auth).toHaveBeenCalledTimes(cookie ? 0 : 1);
  },
);

it('resolves System in the document head even when the account previously selected Dark', async () => {
  mocks.cookies.mockResolvedValue({ get: () => ({ value: 'system' }), has: () => true });
  const html = renderToStaticMarkup(await RootLayout({ children: null }));
  expect(html).toMatch(/<head>.*<script>.*matchMedia.*<\/script>.*<\/head>/s);
  expect(mocks.auth).not.toHaveBeenCalled();
});

it('links the app manifest with cookies so its shortcuts follow the chosen language', async () => {
  mocks.cookies.mockResolvedValue({ get: () => ({ value: 'light' }), has: () => false });
  const html = renderToStaticMarkup(await RootLayout({ children: null }));
  expect(html.match(/<link rel="manifest"[^>]*>/g)).toEqual([
    '<link rel="manifest" href="/app.webmanifest" crossorigin="use-credentials"/>',
  ]);
});

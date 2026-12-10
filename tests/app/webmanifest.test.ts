import { existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createTranslator } from 'next-intl';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/app.webmanifest/route';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';

const state = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fr' }));
vi.mock('next-intl/server', () => ({
  getLocale: async () => state.locale,
  getTranslations: async (namespace: 'meta') =>
    createTranslator({
      locale: state.locale,
      messages: state.locale === 'fr' ? fr : en,
      namespace,
    }),
}));

type Icon = { src: string; sizes: string; purpose: string };
const publicFile = (src: string) => path.join(process.cwd(), 'public', src.split('?')[0]);

beforeEach(() => {
  state.locale = 'en';
});

it.each([
  { locale: 'en' as const, names: ['Favorites', 'Collections'] },
  { locale: 'fr' as const, names: ['Favoris', 'Collections'] },
])('names the shortcuts in $locale', async ({ locale, names }) => {
  state.locale = locale;
  const response = await GET();
  expect(response.headers.get('content-type')).toBe('application/manifest+json');
  // A cached copy would keep the previous language after switching.
  expect(response.headers.get('cache-control')).toBe('private, no-cache');
  const manifest = await response.json();
  expect(manifest.lang).toBe(locale);
  expect(manifest.shortcuts.map((item: { name: string }) => item.name)).toEqual(names);
  expect(manifest.shortcuts.map((item: { url: string }) => item.url)).toEqual([
    '/favorites',
    '/collections',
  ]);
});

it('keeps the identity of apps installed before the manifest had an id', async () => {
  const manifest = await (await GET()).json();
  expect(manifest).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone' });
});

it('lists icons that exist at their declared size', async () => {
  const { icons } = (await (await GET()).json()) as { icons: Icon[] };
  for (const { src, sizes } of icons) {
    expect(existsSync(publicFile(src)), src).toBe(true);
    const { width, height } = await sharp(publicFile(src)).metadata();
    expect(`${width}x${height}`).toBe(sizes);
  }
});

it('fills the maskable icon and keeps the mark inside the safe circle', async () => {
  const { icons } = (await (await GET()).json()) as { icons: Icon[] };
  const maskable = icons.filter(({ purpose }) => purpose === 'maskable');
  expect(maskable).toHaveLength(1);
  const { data, info } = await sharp(publicFile(maskable[0].src))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const background = data.subarray(0, 4);
  expect(background[3]).toBe(255);
  const center = info.width / 2;
  let furthest = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      const at = (y * info.width + x) * 4;
      if (data.compare(background, 0, 4, at, at + 4) !== 0)
        furthest = Math.max(furthest, Math.hypot(x + 0.5 - center, y + 0.5 - center));
    }
  expect(furthest).toBeGreaterThan(0);
  expect(furthest).toBeLessThanOrEqual(info.width * 0.4);
});

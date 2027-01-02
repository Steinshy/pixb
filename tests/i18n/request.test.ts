import { beforeEach, expect, it, vi } from 'vitest';

import { locales } from '@/i18n/config';
import en from '@/messages/en.json';

const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, language: '' }));
vi.mock('next-intl/server', () => ({ getRequestConfig: (load: unknown) => load }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'NEXT_LOCALE' && request.cookie ? { value: request.cookie } : undefined,
  }),
  headers: async () => new Headers({ 'accept-language': request.language }),
}));

const loadConfig = async () =>
  ((await import('@/i18n/request')).default as unknown as () => Promise<unknown>)();

beforeEach(() => {
  request.cookie = undefined;
  request.language = '';
});

it.each(locales)('loads the messages for the saved language preference %s', async (locale) => {
  request.cookie = locale;
  request.language = 'en-US';
  const messages = (await import(`../../messages/${locale}.json`)).default;
  expect(await loadConfig()).toEqual({ locale, messages });
});

it('falls back to the browser language without a saved preference', async () => {
  request.language = 'fr-FR,fr;q=0.9';
  expect(await loadConfig()).toMatchObject({ locale: 'fr' });
});

it('uses English when neither the preference nor the browser match', async () => {
  request.cookie = 'xx';
  request.language = 'ja-JP';
  expect(await loadConfig()).toEqual({ locale: 'en', messages: en });
});

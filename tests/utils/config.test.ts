import { afterEach, expect, it, vi } from 'vitest';

import { getApiUrlWithPort } from '@/lib/utils/config';

afterEach(() => vi.unstubAllEnvs());

it('uses API version 1 when no version is configured', () => {
  vi.stubEnv('NEXT_PUBLIC_API_VERSION', '');
  expect(getApiUrlWithPort()).toBe('/api/v1');
});

it('uses the configured API version on the same origin', () => {
  vi.stubEnv('NEXT_PUBLIC_API_VERSION', '2');
  expect(getApiUrlWithPort()).toBe('/api/v2');
});

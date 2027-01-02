import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';
import nextConfig from '@/next.config.mjs';

const headersOf = async (pathname: string) =>
  (await unstable_getResponseFromNextConfig({ url: `https://pixb.test${pathname}`, nextConfig }))
    .headers;

const variants = ['raw', 'dl', 'thumb', 'cover', 'preview', 'live'];

describe('security headers', () => {
  it.each(variants.flatMap((variant) => [`/${variant}/abc.jpg`, `/c/link/${variant}/abc.jpg`]))(
    'leaves the policy of %s to its route',
    async (pathname) => {
      const headers = await headersOf(pathname);
      expect(headers.get('content-security-policy')).toBeNull();
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('x-frame-options')).toBe('SAMEORIGIN');
      expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(headers.get('permissions-policy')).toContain('camera=()');
    },
  );

  it.each([
    '/',
    '/c/link',
    '/c/raw',
    '/c/rawabc',
    '/c/preview123',
    '/s/live123',
    '/s/raw',
    '/collections/1',
    '/avatar/token',
    '/c/link/download',
    '/thumbnails',
    '/raw/abc/more',
  ])('sends the page policy with %s', async (pathname) => {
    expect((await headersOf(pathname)).get('content-security-policy')).toContain(
      "default-src 'self'",
    );
  });
});

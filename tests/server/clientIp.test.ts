import { afterEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/server/logger', () => ({ logger }));

import { clientIpFrom } from '@/lib/server/clientIp';
import { checkRateLimit, getClientIp } from '@/lib/server/rateLimit';

const from = (headers: Record<string, string>) => clientIpFrom(new Headers(headers));

afterEach(() => {
  delete process.env.TRUSTED_PROXIES;
  vi.clearAllMocks();
});

describe('the visitor address', () => {
  it('ignores whatever a visitor puts in front of what Cloudflare appends', () => {
    expect(from({ 'x-forwarded-for': '1.2.3.4, 198.51.100.7' })).toBe('198.51.100.7');
    expect(from({ 'x-forwarded-for': '10.0.0.1, 127.0.0.1, 198.51.100.7' })).toBe('198.51.100.7');
  });

  it('takes the single address a replacing proxy (Caddy, Nginx) writes', () => {
    expect(from({ 'x-forwarded-for': '198.51.100.7' })).toBe('198.51.100.7');
  });

  it('skips local proxies chained after the public one', () => {
    expect(from({ 'x-forwarded-for': '1.2.3.4, 198.51.100.7, 172.18.0.2, ::1' })).toBe(
      '198.51.100.7',
    );
    expect(from({ 'x-forwarded-for': '2001:db8::1, fd00::2, fe80::3' })).toBe('2001:db8::1');
  });

  it('treats a visitor on your own network as themselves', () => {
    expect(from({ 'x-forwarded-for': '192.168.1.50' })).toBe('192.168.1.50');
    expect(from({ 'x-forwarded-for': '192.168.1.50, 172.18.0.2' })).toBe('192.168.1.50');
  });

  it('reads ports, brackets and IPv4-mapped addresses as plain addresses', () => {
    expect(from({ 'x-forwarded-for': '198.51.100.7:4711' })).toBe('198.51.100.7');
    expect(from({ 'x-forwarded-for': '[2001:db8::1]:443' })).toBe('2001:db8::1');
    expect(from({ 'x-forwarded-for': '[2001:db8::1]' })).toBe('2001:db8::1');
    expect(from({ 'x-forwarded-for': '::FFFF:198.51.100.7' })).toBe('198.51.100.7');
    expect(from({ 'x-forwarded-for': '1.2.3.4, ::ffff:10.0.0.9' })).toBe('1.2.3.4');
  });

  it('never returns something that is not an address', () => {
    expect(from({ 'x-forwarded-for': 'unknown, 198.51.100.7, garbage' })).toBe('198.51.100.7');
    expect(from({ 'x-forwarded-for': 'nonsense' })).toBeNull();
    expect(from({ 'x-forwarded-for': ' , ' })).toBeNull();
    expect(from({})).toBeNull();
  });

  it('falls back to X-Real-IP only when there is no forwarded list', () => {
    expect(from({ 'x-real-ip': '198.51.100.8' })).toBe('198.51.100.8');
    expect(from({ 'x-real-ip': 'nope' })).toBeNull();
    expect(from({ 'x-forwarded-for': '198.51.100.7', 'x-real-ip': '1.2.3.4' })).toBe(
      '198.51.100.7',
    );
  });

  it('never believes CF-Connecting-IP, which a visitor can send too', () => {
    expect(from({ 'cf-connecting-ip': '1.2.3.4' })).toBeNull();
  });
});

describe('TRUSTED_PROXIES', () => {
  it('adds public proxies, by address or range, to the local ones', () => {
    const headers = { 'x-forwarded-for': '1.2.3.4, 198.51.100.7, 203.0.113.9' };
    expect(from(headers)).toBe('203.0.113.9');
    process.env.TRUSTED_PROXIES = '203.0.113.0/24';
    expect(from(headers)).toBe('198.51.100.7');
    process.env.TRUSTED_PROXIES = ' 203.0.113.9 , 198.51.100.7/32 ';
    expect(from(headers)).toBe('1.2.3.4');
    process.env.TRUSTED_PROXIES = '2001:db8::/32';
    expect(from({ 'x-forwarded-for': '198.51.100.7, 2001:db8::5' })).toBe('198.51.100.7');
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('ignores entries that are not addresses or ranges, and says so', () => {
    process.env.TRUSTED_PROXIES =
      'proxy.example, 203.0.113.0/, 203.0.113.0/33, ::/129, 1.2.3.4/8/1, ,';
    expect(from({ 'x-forwarded-for': '198.51.100.7, 203.0.113.9' })).toBe('203.0.113.9');
    expect(logger.warn).toHaveBeenCalledTimes(5);
  });

  it('reads the setting once, and again only when it changes', () => {
    process.env.TRUSTED_PROXIES = 'bad';
    from({ 'x-forwarded-for': '198.51.100.7' });
    from({ 'x-forwarded-for': '198.51.100.7' });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    process.env.TRUSTED_PROXIES = 'worse';
    from({ 'x-forwarded-for': '198.51.100.7' });
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe('rate limits behind Cloudflare', () => {
  it('still count a visitor who invents a new address for every attempt', () => {
    const attempt = (n: number) =>
      checkRateLimit(
        `login:${getClientIp(
          new Request('http://pixb.test/api/v1/sessions', {
            headers: { 'x-forwarded-for': `9.9.9.${n}, 198.51.100.77` },
          }),
        )}`,
        { maxAttempts: 3, windowMs: 60_000 },
      );
    expect([1, 2, 3, 4, 5].map(attempt)).toEqual([true, true, true, false, false]);
  });

  it('gives requests without any address one shared key', () => {
    expect(getClientIp(new Request('http://pixb.test/'))).toBe('unknown');
  });
});

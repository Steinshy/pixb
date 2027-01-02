import { describe, expect, it, vi } from 'vitest';
import { unlockResponse } from '@/lib/server/unlockRoute';

const unlock = vi.fn(async () => ({ state: 'invalid' as const }));

const tryPassword = (limit: string, address: string) =>
  unlockResponse(
    new Request('http://localhost', {
      method: 'POST',
      headers: { 'x-forwarded-for': address },
      body: JSON.stringify({ password: 'guess' }),
    }),
    { limit, cookie: 'unlock', path: '/', unlock },
  );

describe('share password attempts', () => {
  it('are limited for one link however many addresses they come from', async () => {
    // An address that is already stopped uses none of the link's allowance.
    for (let i = 0; i < 200; i++) await tryPassword('file-unlock:one', '198.51.100.1');
    for (let i = 0; i < 95; i++) {
      expect((await tryPassword('file-unlock:one', `203.0.113.${i}`)).status).toBe(401);
    }
    unlock.mockClear();
    expect((await tryPassword('file-unlock:one', '198.51.100.2')).status).toBe(429);
    expect(unlock).not.toHaveBeenCalled();
    expect((await tryPassword('file-unlock:two', '198.51.100.2')).status).toBe(401);
  });
});

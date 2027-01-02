import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lines: Record<string, unknown>[] = [];
const transport = vi.hoisted(() => vi.fn());

// Real pino, with its worker-thread output replaced by the list above.
vi.mock('pino', async (importActual) => {
  const { default: pino } = await importActual<typeof import('pino')>();
  const fake = (...args: Parameters<typeof pino>) => pino(...args);
  return { default: Object.assign(fake, pino, { transport }) };
});

async function loadLogger(nodeEnv: string) {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.stubEnv('VITEST', '');
  return import('@/lib/server/logger');
}

beforeEach(() => {
  lines.length = 0;
  transport.mockReset().mockImplementation(
    () =>
      new Writable({
        write(chunk, _encoding, done) {
          lines.push(JSON.parse(String(chunk)));
          done();
        },
      }),
  );
});
afterEach(() => vi.unstubAllEnvs());

const request = (method: string, headers: Record<string, string> = {}) =>
  new Request('https://pixb.test/api/v1/medias?token=private', { method, headers });

describe('log output', () => {
  it('writes redacted JSON to standard output in production', async () => {
    const { logger } = await loadLogger('production');
    logger.debug('left out');
    logger.info({ password: 'hunter2', user: { token: 'abc' } }, 'Signed in');
    expect(transport).toHaveBeenCalledWith({
      targets: [{ target: 'pino/file', options: { destination: 1 } }],
    });
    expect(lines).toEqual([
      expect.objectContaining({
        service: 'pixb',
        env: 'production',
        msg: 'Signed in',
        password: '[REDACTED]',
        user: { token: '[REDACTED]' },
      }),
    ]);
  });

  it('also writes to LOG_FILE when it is set', async () => {
    vi.stubEnv('LOG_FILE', ' /logs/pixb.log ');
    await loadLogger('production');
    expect(transport.mock.calls[0][0].targets).toEqual([
      { target: 'pino/file', options: { destination: 1 } },
      { target: 'pino/file', options: { destination: '/logs/pixb.log', mkdir: true } },
    ]);
  });

  it.each(['development', ''])('prints readable debug lines when NODE_ENV is "%s"', async (env) => {
    const { logger, pinoBase } = await loadLogger(env);
    expect(logger.level).toBe('debug');
    expect(pinoBase.base.env).toBe('development');
    expect(transport).not.toHaveBeenCalled();
  });

  it('stays silent in tests', async () => {
    expect((await loadLogger('test')).logger.level).toBe('silent');
  });
});

describe('request log', () => {
  it('records a request and its answer under one id, without the query', async () => {
    const { withAppRouteLogger } = await loadLogger('production');
    const handler = withAppRouteLogger(() => new Response('ok'));
    await handler(request('GET', { 'x-amzn-trace-id': 'Root=1-abc' }));
    const shared = { request_id: 'Root=1-abc', route: 'GET /api/v1/medias' };
    expect(lines).toEqual([
      expect.objectContaining({ ...shared, event: 'http.request' }),
      expect.objectContaining({ ...shared, event: 'http.response', status: 200 }),
    ]);
  });

  it('treats a request that calls itself internal like any other', async () => {
    const { withAppRouteLogger } = await loadLogger('production');
    const handler = withAppRouteLogger(() => new Response('ok'));
    const response = await handler(
      request('POST', { 'x-internal-request': '1', 'sec-fetch-site': 'cross-site' }),
    );
    expect(response.status).toBe(403);
    expect(lines).toEqual([expect.objectContaining({ event: 'http.request' })]);
  });

  it.each([
    [new Error('disk full'), 'disk full'],
    ['not an error', 'Unknown error'],
  ])('records a failure and passes it on: %s', async (thrown, message) => {
    const { withAppRouteLogger } = await loadLogger('production');
    const handler = withAppRouteLogger(() => {
      throw thrown;
    });
    await expect(handler(request('GET'))).rejects.toBe(thrown);
    expect(lines.at(-1)).toMatchObject({ event: 'http.error', error: message });
  });
});

describe('cross-site protection', () => {
  const site = { host: 'pixb.test' };

  it.each([
    ['another origin', { ...site, origin: 'https://evil.test' }],
    ['an unreadable origin', { ...site, origin: 'null' }],
    ['a cross-site fetch', { ...site, 'sec-fetch-site': 'cross-site' }],
    ['a sibling subdomain', { ...site, 'sec-fetch-site': 'same-site' }],
  ])('refuses a change from %s', async (_, headers) => {
    const { withAppRouteLogger } = await loadLogger('test');
    const handler = vi.fn(() => new Response('changed'));
    const response = await withAppRouteLogger(handler)(request('POST', headers));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'forbidden' });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    ['a change from the same origin', 'POST', { ...site, origin: 'https://pixb.test' }],
    ['a change typed in the address bar', 'POST', { ...site, 'sec-fetch-site': 'none' }],
    ['an origin when no host is known', 'POST', { origin: 'https://pixb.test' }],
    [
      'an API key from anywhere',
      'POST',
      { ...site, authorization: 'Bearer key', origin: 'https://evil.test' },
    ],
    ['a read from another origin', 'GET', { ...site, origin: 'https://evil.test' }],
  ])('allows %s', async (_, method, headers) => {
    const { withAppRouteLogger } = await loadLogger('test');
    const handler = vi.fn(() => new Response('done'));
    const response = await withAppRouteLogger(handler)(request(method, headers));
    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });
});

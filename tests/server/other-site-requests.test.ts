import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  handler: vi.fn(),
  logout: vi.fn(),
  admin: vi.fn(),
}));
vi.mock('@/lib/actions/auth', () => ({ serverLogout: state.logout }));
vi.mock('@/lib/server/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/api')>()),
  requireApiAdmin: state.admin,
}));

import { POST as logout } from '@/app/auth/logout/route';
import { PATCH as saveInstance } from '@/app/api/v1/instance/route';
import { POST as tryImmich } from '@/app/api/v1/instance/immich/route';
import { libraryRoute } from '@/lib/server/libraryRoute';

const library = libraryRoute(async () => {
  state.handler();
  return new Response('done');
});
const context = { params: Promise.resolve({}) };
const request = (headers: Record<string, string>) =>
  new Request('https://pixb.test/api', { method: 'POST', headers });
const elsewhere = { host: 'pixb.test', origin: 'https://other.test' };

beforeEach(() => vi.clearAllMocks());

describe('changes asked for by another site', () => {
  it.each([
    ['sign-out', () => logout(request(elsewhere))],
    ['instance settings', () => saveInstance(request(elsewhere))],
    ['the Immich check', () => tryImmich(request(elsewhere))],
    ['a library route', () => library(request(elsewhere), context)],
  ])('are refused by %s', async (_, send) => {
    const response = await send();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'forbidden' });
    for (const called of Object.values(state)) expect(called).not.toHaveBeenCalled();
  });

  it.each([
    ['a page of PixB', { host: 'pixb.test', origin: 'https://pixb.test' }],
    ['a script or an app', {}],
    ['an API key', { ...elsewhere, authorization: 'Bearer key' }],
  ] as [string, Record<string, string>][])('are not what %s sends', async (_, headers) => {
    expect((await library(request(headers), context)).status).toBe(200);
    expect((await logout(request(headers))).status).toBe(200);
  });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeImmich, type FakeImmich } from '../../server/imports/fakeImmich';

const state = vi.hoisted(() => ({ auth: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/server/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: state.auth,
}));
vi.mock('@/lib/server/instance', () => ({
  getInstanceSettings: vi.fn(),
  updateInstanceSettings: state.save,
}));
import { PATCH } from '@/app/api/v1/instance/route';
import { POST } from '@/app/api/v1/instance/immich/route';
import { ImmichError } from '@/lib/server/imports/immich';

const ask = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/v1/instance/immich', { method, body: JSON.stringify(body) });
const signIn = (role: number) =>
  state.auth.mockResolvedValue({ user: { id: 1n, role }, session: {} });
let server: FakeImmich;
beforeEach(async () => {
  server = await fakeImmich();
  signIn(1);
});
afterEach(() => server.close());

it('answers an administrator with the address as PixB reads it and the version there', async () => {
  const response = await POST(ask({ address: server.address.replace('http://', ' ') }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ address: server.address, version: '4.0.1' });
});
it('contacts nothing for anyone else', async () => {
  signIn(0);
  expect((await POST(ask({ address: server.address }))).status).toBe(403);
  state.auth.mockResolvedValue(null);
  expect((await POST(ask({ address: server.address }))).status).toBe(401);
  expect(server.requests).toHaveLength(0);
});
it.each([{}, { address: ' ' }, { address: 5 }])('needs an address, not %j', async (body) => {
  const response = await POST(ask(body));
  expect(response.status).toBe(422);
  expect((await response.json()).items).toHaveProperty('address');
});
it('says what is wrong with an address, also when it is being saved', async () => {
  const codeOf = async (response: Response) => [response.status, (await response.json()).code];
  expect(await codeOf(await POST(ask({ address: '11111' })))).toEqual([422, 'invalidAddress']);
  server.version = { major: 1, minor: 0, patch: 0 };
  expect(await codeOf(await POST(ask({ address: server.address })))).toEqual([
    422,
    'unsupportedVersion',
  ]);
  await server.close();
  expect(await codeOf(await POST(ask({ address: server.address })))).toEqual([422, 'unreachable']);
  state.save.mockRejectedValue(new ImmichError('unreachable'));
  expect(await codeOf(await PATCH(ask({ settings: {} }, 'PATCH')))).toEqual([422, 'unreachable']);
});
it('blames nobody when the administrator leaves before the answer', async () => {
  const page = new AbortController();
  server.intercept = () => page.abort();
  const request = new Request('http://localhost/api/v1/instance/immich', {
    method: 'POST',
    body: JSON.stringify({ address: server.address }),
    signal: page.signal,
  });
  await expect(POST(request)).rejects.toMatchObject({ name: 'AbortError' });
});

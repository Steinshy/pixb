import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeMailServer } from '../../server/fakeMailServer';

const state = vi.hoisted(() => ({ auth: vi.fn(), settings: vi.fn(), upsert: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({
  prisma: { setting: { findMany: state.settings, upsert: state.upsert } },
}));
vi.mock('@/lib/server/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: state.auth,
}));
import { POST } from '@/app/api/v1/settings/smtp/test/route';
import { PUT } from '@/app/api/v1/settings/smtp/route';

let server: Awaited<ReturnType<typeof fakeMailServer>>;
const signIn = (role: number) =>
  state.auth.mockResolvedValue({
    user: { id: 1n, role, email: 'admin@example.test', locale: 'fr' },
    session: {},
  });
const settings = (more: object = {}) => ({
  host: '127.0.0.1',
  port: server.port,
  user: '',
  from: 'photos@example.test',
  secure: false,
  ...more,
});
const ask = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/v1/settings/smtp/test', { method, body: JSON.stringify(body) });
const restart = async (answers: Record<string, string>) => {
  await server.close();
  server = await fakeMailServer(answers);
};
beforeEach(async () => {
  vi.stubEnv('SMTP_HOST', '');
  state.settings.mockResolvedValue([]);
  state.upsert.mockReset();
  server = await fakeMailServer();
  signIn(1);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
});

it('delivers a test email to the administrator, in their language, and saves nothing', async () => {
  const response = await POST(ask(settings()));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ email: 'admin@example.test' });
  expect(server.emails).toHaveLength(1);
  expect(server.emails[0]).toContain('To: admin@example.test');
  expect(server.emails[0]).toContain('e-mail de test');
  expect(server.emails[0]).toContain('Bonjour de la part de PixB');
  expect(state.upsert).not.toHaveBeenCalled();
});
it('signs in with the saved password when the field is blank', async () => {
  state.settings.mockResolvedValue([
    { key: 'smtp.host', value: '127.0.0.1' },
    { key: 'smtp.pass', value: 'kept' },
  ]);
  const signedInWith = () =>
    Buffer.from(
      server.commands.findLast((line) => line.startsWith('AUTH'))!.split(' ')[2],
      'base64',
    ).toString();
  await restart({ AUTH: '235 welcome' });
  await POST(ask(settings({ user: 'mailer', pass: '' })));
  expect(signedInWith()).toBe('\0mailer\0kept');
  await POST(ask(settings({ user: 'mailer', pass: 'typed' })));
  expect(signedInWith()).toBe('\0mailer\0typed');
});
it.each([
  ['auth', { AUTH: '535 5.7.8 wrong password' }, '535 5.7.8 wrong password'],
  ['refused', { RCPT: '550 no such person' }, '550 no such person'],
])('says it was %s, in the words of the server', async (problem, answers, detail) => {
  await restart(answers);
  const response = await POST(
    ask(settings(problem === 'auth' ? { user: 'mailer', pass: 'nope' } : {})),
  );
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ code: 'mailFailed', items: { problem, detail } });
});
it('tells a wrong TLS option from a server that is not there', async () => {
  const problem = async (body: unknown) => (await (await POST(ask(body))).json()).items.problem;
  expect(await problem(settings({ secure: true }))).toBe('tls');
  const gone = settings();
  await server.close();
  expect(await problem(gone)).toBe('unreachable');
  server = await fakeMailServer();
});
it('contacts nothing for anyone else', async () => {
  signIn(0);
  expect((await POST(ask(settings()))).status).toBe(403);
  state.auth.mockResolvedValue(null);
  expect((await POST(ask(settings()))).status).toBe(401);
  expect(server.commands).toEqual([]);
});
it('needs a host and a sender address', async () => {
  const items = async (body: unknown) => (await (await POST(ask(body))).json()).items;
  expect(await items(null)).toHaveProperty('host');
  expect(await items(settings({ from: 'photos' }))).toHaveProperty('from');
  expect(await items(settings({ from: '', user: 'mailer' }))).toHaveProperty('from');
  expect(server.commands).toEqual([]);
});
it.each([
  ['photos@example.test', 'photos@example.test'],
  ["o'brien@example.test", "o'brien@example.test"],
  ['pixb@nas', 'pixb@nas'],
  ['PixB <pixb@nas>', 'pixb@nas'],
  ['PixB, home <photos@example.test>', 'photos@example.test'],
  ['"photos@example.test" <photos@example.test>', 'photos@example.test'],
])('sends from %s', async (from, address) => {
  expect((await POST(ask(settings({ from })))).status).toBe(200);
  expect(server.commands).toContain(`MAIL FROM:<${address}>`);
});
it.each([
  'photos@example..test',
  'photos@.test',
  'photos@example.test.',
  'one@example.test <two@example.test>',
  'one,two@example.test',
  '"photos@example.test"',
  'photos@example.test PixB',
])('blames the sender address for %s, not the mail server', async (from) => {
  const response = await POST(ask(settings({ from })));
  expect(response.status).toBe(422);
  expect((await response.json()).items).toHaveProperty('from');
  expect(server.commands).toEqual([]);
});
it('does not save a mail server without a usable sender', async () => {
  const save = async (more: object) => (await PUT(ask(settings(more), 'PUT'))).status;
  expect(await save({ from: '', user: 'mailer' })).toBe(422);
  expect(state.upsert).not.toHaveBeenCalled();
  expect(await save({ from: '', user: 'mailer@example.test' })).toBe(200);
  expect(await save({ from: 'PixB <pixb@nas>' })).toBe(200);
  expect(await save({ host: '', from: '' })).toBe(200);
});
it.each(['POST', 'PUT'])(
  'asks for the password again before using it with another server (%s)',
  async (method) => {
    vi.stubEnv('ENCRYPTION_KEY', 'a-made-up-key-of-at-least-32-characters');
    state.settings.mockResolvedValue([
      { key: 'smtp.host', value: 'Old.Example.Test' },
      { key: 'smtp.pass', value: 'kept' },
    ]);
    const send = (body: unknown) => (method === 'POST' ? POST(ask(body)) : PUT(ask(body, 'PUT')));
    const response = await send(settings({ user: 'mailer', pass: '' }));
    expect(response.status).toBe(422);
    expect((await response.json()).items).toEqual({ pass: ['is required'] });
    expect(server.commands).toEqual([]);
    expect(state.upsert).not.toHaveBeenCalled();
  },
);
it('saves a blank password field for the same server, in any letter case and on any port', async () => {
  vi.stubEnv('ENCRYPTION_KEY', 'a-made-up-key-of-at-least-32-characters');
  state.settings.mockResolvedValue([
    { key: 'smtp.host', value: 'Mail.Example.Test' },
    { key: 'smtp.pass', value: 'kept' },
  ]);
  const body = settings({ host: 'mail.example.test', port: 2525, user: 'mailer' });
  expect((await PUT(ask(body, 'PUT'))).status).toBe(200);
});
it('drops the saved password when the new server has no user name to use it with', async () => {
  state.settings.mockResolvedValue([
    { key: 'smtp.host', value: 'old.example.test' },
    { key: 'smtp.pass', value: 'kept' },
  ]);
  expect((await PUT(ask(settings(), 'PUT'))).status).toBe(200);
  expect(state.upsert).toHaveBeenCalledWith(
    expect.objectContaining({ where: { key: 'smtp.pass' }, update: { value: '' } }),
  );
});
it('keeps the saved password while email is turned off', async () => {
  vi.stubEnv('ENCRYPTION_KEY', 'a-made-up-key-of-at-least-32-characters');
  state.settings.mockResolvedValue([
    { key: 'smtp.host', value: 'old.example.test' },
    { key: 'smtp.pass', value: 'kept' },
  ]);
  expect((await PUT(ask(settings({ host: '', user: 'mailer' }), 'PUT'))).status).toBe(200);
});

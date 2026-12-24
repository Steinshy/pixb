import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { serveAvatarFile } from '@/lib/server/avatars/serve';

const resolveAvatarToken = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server/avatars/token', () => ({ resolveAvatarToken }));

let storage: string, directory: string;
const avatar = (name: string) => ({ id: 1n, avatar_data: path.join(directory, name) });

beforeAll(async () => {
  storage = await mkdtemp(path.join(tmpdir(), 'pixb-avatar-'));
  vi.stubEnv('STORAGE_PATH', storage);
  directory = path.join(storage, 'uploads', '1', 'profile_picture');
  await mkdir(directory, { recursive: true });
  const files = ['me_large.webp', 'me_medium.webp', 'me_small.webp', 'photo.PNG', 'plain'];
  await Promise.all(files.map((name) => writeFile(path.join(directory, name), `bytes of ${name}`)));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(storage, { recursive: true, force: true });
});
beforeEach(() => resolveAvatarToken.mockReset());

describe('serving avatars', () => {
  it.each([
    [undefined, 'me_large.webp'],
    ['large', 'me_large.webp'],
    ['medium', 'me_medium.webp'],
    ['small', 'me_small.webp'],
  ] as const)('sends the file for size %s', async (variant, name) => {
    resolveAvatarToken.mockResolvedValue(avatar('me_large.webp'));
    const response = await serveAvatarFile('token', variant);
    const body = `bytes of ${name}`;
    expect(resolveAvatarToken).toHaveBeenCalledWith('token');
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'image/webp',
      'content-disposition': `inline; filename="${name}"`,
      'content-length': String(body.length),
      'cache-control': 'public, max-age=3600',
    });
    expect(await response.text()).toBe(body);
  });

  it.each([
    ['photo.PNG', 'image/png'],
    ['plain', 'image/webp'],
  ])('sends %s as %s', async (name, type) => {
    resolveAvatarToken.mockResolvedValue(avatar(name));
    const response = await serveAvatarFile('token');
    expect(response.headers.get('content-type')).toBe(type);
    expect(await response.text()).toBe(`bytes of ${name}`);
  });

  it.each([
    ['the token is unknown', () => null],
    ['the user has no avatar', () => ({ id: 1n, avatar_data: null })],
    ['the file is gone', () => avatar('missing_large.webp')],
  ])('answers 404 when %s', async (_reason, user) => {
    resolveAvatarToken.mockResolvedValue(user());
    const response = await serveAvatarFile('token', 'small');
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Avatar not found');
  });

  it.each([
    ['outside storage', () => path.join(storage, 'secrets.json')],
    ['among the original files', () => path.join(storage, 'uploads', '1', 'media', 'private.jpg')],
    [
      'in another account',
      () => path.join(storage, 'uploads', '2', 'profile_picture', 'other_large.webp'),
    ],
    [
      'reached by climbing out of the folder',
      () => `${directory}${path.sep}..${path.sep}media${path.sep}private.jpg`,
    ],
  ])('never sends a file %s', async (_where, target) => {
    await mkdir(path.dirname(target()), { recursive: true });
    await writeFile(target(), 'private');
    resolveAvatarToken.mockResolvedValue({ id: 1n, avatar_data: target() });
    const response = await serveAvatarFile('token');
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Avatar not found');
  });
});

import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  auth: vi.fn(),
  deleteAvatars: vi.fn(),
  update: vi.fn(),
  serialize: vi.fn(),
}));
vi.mock('@/lib/server/auth', () => ({ getAuthFromRequest: state.auth }));
vi.mock('@/lib/server/avatars/storage', () => ({ deleteAllUserAvatars: state.deleteAvatars }));
vi.mock('@/lib/db/prisma', () => ({ prisma: { user: { update: state.update } } }));
vi.mock('@/lib/server/serializers/user', () => ({ serializeUser: state.serialize }));
vi.mock('@/lib/server/appUrl', () => ({ getAppUrlFromHeaders: async () => 'https://pixb.test' }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

import { removeProfilePicture } from '@/lib/actions/avatars';

beforeEach(() => {
  vi.clearAllMocks();
  state.update.mockResolvedValue({ id: 1n, avatar_data: null });
  state.serialize.mockReturnValue({ id: '1', type: 'user' });
});

it.each([
  ['no session', null],
  ['a user without a live session', { user: { id: 1n }, session: null }],
])('refuses to remove a picture with %s', async (_label, auth) => {
  state.auth.mockResolvedValue(auth);
  expect(await removeProfilePicture()).toEqual({
    error: { message: 'Unauthorized', status: 401 },
  });
  expect(state.deleteAvatars).not.toHaveBeenCalled();
});

it('deletes the stored files before clearing the picture and returns the updated user', async () => {
  state.auth.mockResolvedValue({ user: { id: 1n }, session: { id: 2n } });
  expect(await removeProfilePicture()).toEqual({ data: { id: '1', type: 'user' } });
  expect(state.deleteAvatars).toHaveBeenCalledWith(1n);
  expect(state.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { avatar_data: null } });
  expect(state.deleteAvatars.mock.invocationCallOrder[0]).toBeLessThan(
    state.update.mock.invocationCallOrder[0],
  );
  expect(state.serialize).toHaveBeenCalledWith(expect.anything(), 'https://pixb.test');
});

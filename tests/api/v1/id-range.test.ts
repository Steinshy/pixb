import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  findUser: vi.fn(),
  deleteUser: vi.fn(),
  findSession: vi.fn(),
  findPasskey: vi.fn(),
  purge: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { count: async () => 2, findUnique: state.findUser, delete: state.deleteUser },
    session: { findFirst: state.findSession },
    passkeyCredential: { findFirst: state.findPasskey },
  },
}));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromRequest: async () => ({ user: { id: 1n, role: 1 }, session: { id: 2n } }),
}));
vi.mock('@/lib/server/users/purge', () => ({ deleteUserData: state.purge }));

import { DELETE as deleteUser } from '@/app/api/v1/users/[id]/delete/route';
import { DELETE as deleteSession } from '@/app/api/v1/sessions/[id]/route';
import { DELETE as deletePasskey } from '@/app/api/v1/user/passkeys/[id]/route';
import { libraryId } from '@/lib/server/library';

const TOO_LARGE = '9223372036854775808';
const remove = (route: typeof deleteUser, id: string) =>
  route(new Request('http://local', { method: 'DELETE' }), { params: Promise.resolve({ id }) });

beforeEach(() => vi.clearAllMocks());

describe('ids the database cannot hold', () => {
  it.each(['word', TOO_LARGE, '7'])('finds no user to delete for %s', async (id) => {
    state.findUser.mockResolvedValue(null);
    expect((await remove(deleteUser, id)).status).toBe(404);
    expect(state.purge).not.toHaveBeenCalled();
    expect(state.deleteUser).not.toHaveBeenCalled();
  });

  it('refuses them for sessions and passkeys', async () => {
    expect((await remove(deleteSession, TOO_LARGE)).status).toBe(400);
    expect((await remove(deletePasskey, TOO_LARGE)).status).toBe(400);
    expect(state.findSession).not.toHaveBeenCalled();
    expect(state.findPasskey).not.toHaveBeenCalled();
  });

  it('refuses them for files and collections', () => {
    expect(() => libraryId(TOO_LARGE)).toThrow('notFound');
  });
});

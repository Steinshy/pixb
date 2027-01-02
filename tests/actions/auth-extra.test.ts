import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  auth: vi.fn(),
  deleteSessions: vi.fn(),
  clearCookie: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: { session: { deleteMany: state.deleteSessions } } }));
vi.mock('@/lib/server/auth', () => ({ getAuthFromRequest: state.auth }));
vi.mock('@/lib/server/cookies', () => ({ clearPixbSessionCookie: state.clearCookie }));
import { serverLogout } from '@/lib/actions/auth';
import { POST } from '@/app/auth/logout/route';
beforeEach(() => {
  vi.clearAllMocks();
  state.auth.mockResolvedValue({ user: { id: 1n }, session: { id: 2n, user_id: 1n } });
});
const signOut = () => new Request('http://local/auth/logout', { method: 'POST' });

describe('POST /auth/logout', () => {
  it('ends the session on the server, not just in this browser', async () => {
    const response = await POST(signOut());
    expect(await response.json()).toEqual({ success: true });
    expect(state.deleteSessions).toHaveBeenCalledWith({ where: { id: 2n, user_id: 1n } });
    expect(state.clearCookie).toHaveBeenCalledOnce();
  });
  it('still succeeds when the session has already ended', async () => {
    state.auth.mockResolvedValue(null);
    expect((await POST(signOut())).status).toBe(200);
    expect(state.deleteSessions).not.toHaveBeenCalled();
    expect(state.clearCookie).toHaveBeenCalledOnce();
  });
  it('keeps the cookie for a retry when the session could not be ended', async () => {
    state.deleteSessions.mockRejectedValueOnce(new Error('database down'));
    await expect(POST(signOut())).rejects.toThrow('database down');
    expect(state.clearCookie).not.toHaveBeenCalled();
  });
});
describe('retained authentication actions', () => {
  it('logs out only the active owner session and clears the cookie', async () => {
    await serverLogout();
    expect(state.deleteSessions).toHaveBeenCalledWith({ where: { id: 2n, user_id: 1n } });
    expect(state.clearCookie).toHaveBeenCalled();
  });
  it('clears stale cookies even without a live database session', async () => {
    state.auth.mockResolvedValue(null);
    await serverLogout();
    expect(state.deleteSessions).not.toHaveBeenCalled();
    expect(state.clearCookie).toHaveBeenCalled();
  });
});

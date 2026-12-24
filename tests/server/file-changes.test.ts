import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ scopes: vi.fn(), updateMany: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: { media: { updateMany: state.updateMany } } }));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromRequest: async () => null,
  getApiKeyFromRequest: async () => ({ user: { id: 10n }, apiKey: { id: 1n } }),
  apiKeyHasScope: state.scopes,
}));
vi.mock('@/lib/server/demo', () => ({ demoBrowseOnly: () => false }));

import { PATCH } from '@/app/api/v1/medias/route';

const patch = (body: unknown) =>
  PATCH(new Request('http://local', { method: 'PATCH', body: JSON.stringify(body) }), {
    params: Promise.resolve({}),
  });

beforeEach(() => {
  vi.resetAllMocks();
  state.scopes.mockReturnValue(true);
  state.updateMany.mockResolvedValue({ count: 2 });
});

describe('favorites for several files', () => {
  it.each([true, false])('sets favorite to %s on the caller’s own files only', async (favorite) => {
    const response = await patch({ ids: ['1', '2', '2'], favorite });
    expect(await response.json()).toEqual({ count: 2 });
    expect(state.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1n, 2n] }, user_id: 10n, deleted_at: null },
      data: { is_favorite: favorite },
    });
  });
  it.each([
    ['nothing', null],
    ['no change', { ids: ['1'] }],
    ['a change that is not true or false', { ids: ['1'], favorite: 'yes' }],
    ['no files', { ids: [], favorite: true }],
    ['too many files', { ids: Array.from({ length: 201 }, (_, i) => `${i + 1}`), favorite: true }],
  ])('refuses %s', async (_name, body) => {
    expect((await patch(body)).status).toBe(422);
    expect(state.updateMany).not.toHaveBeenCalled();
  });
  it('says so when none of the files is there', async () => {
    state.updateMany.mockResolvedValue({ count: 0 });
    expect((await patch({ ids: ['1'], favorite: true })).status).toBe(404);
  });
  it('needs permission to write', async () => {
    state.scopes.mockImplementation((_key, scope) => scope !== 'write');
    expect((await patch({ ids: ['1'], favorite: true })).status).toBe(403);
  });
});

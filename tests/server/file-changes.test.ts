import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  scopes: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  findMany: vi.fn(),
  execute: vi.fn(),
  captureDate: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    media: { updateMany: state.updateMany, update: state.update, findMany: state.findMany },
    $executeRaw: state.execute,
  },
}));
vi.mock('@/lib/server/medias/captureDate', () => ({ readCaptureDate: state.captureDate }));
vi.mock('@/lib/server/medias/dimensions', () => ({ readMediaSize: async () => null }));
vi.mock('@/lib/server/medias/playback', () => ({ needsPlaybackCopy: async () => true }));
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
  state.update.mockResolvedValue({});
  state.findMany.mockResolvedValue([]);
  state.execute.mockResolvedValue(2);
});

const uploaded = new Date('2026-05-01T08:00:00Z');
const row = (id: bigint) => ({
  id,
  file_data: `/storage/${id}`,
  mime_type: 'image/jpeg',
  created_at: uploaded,
});

describe('dates for several files', () => {
  it('moves the caller’s own files to a day', async () => {
    const response = await patch({ ids: ['1', '2'], date: '1998-07-14' });
    expect(await response.json()).toEqual({ count: 2 });
    const [sql, ...values] = state.execute.mock.calls[0];
    expect(values).toEqual(['1998-07-14', [1n, 2n], 10n]);
    // Each file keeps its own time of day.
    expect(sql.join('?')).toContain('?::date + "timeline_at"::time');
    expect(sql.join('?')).toContain('"deleted_at" IS NULL');
    expect(state.updateMany).not.toHaveBeenCalled();
  });
  it('reads a file first when that was still waiting, so its playable copy is not forgotten', async () => {
    state.findMany.mockResolvedValue([row(1n)]);
    state.captureDate.mockResolvedValue(null);
    await patch({ ids: ['1'], date: '1998-07-14' });
    expect(state.update).toHaveBeenCalledWith({
      where: { id: 1n, captured_at: null },
      data: expect.objectContaining({ captured_at: uploaded, jobs: expect.anything() }),
    });
    expect(state.update.mock.invocationCallOrder[0]).toBeLessThan(
      state.execute.mock.invocationCallOrder[0],
    );
  });
  it('goes back to the date in each original, else its upload time', async () => {
    const taken = new Date('2024-07-04T16:22:10Z');
    state.findMany.mockResolvedValue([row(1n), row(2n)]);
    state.captureDate.mockResolvedValueOnce(taken).mockResolvedValueOnce(null);
    state.updateMany.mockResolvedValue({ count: 1 });
    expect(await (await patch({ ids: ['1', '2'], date: null })).json()).toEqual({ count: 2 });
    const owned = { user_id: 10n, deleted_at: null, live_photo_id: null };
    expect(state.updateMany.mock.calls).toEqual([
      [{ where: { ...owned, id: 1n }, data: { captured_at: taken } }],
      [{ where: { ...owned, id: 2n }, data: { captured_at: uploaded } }],
    ]);
  });
  it.each(['', '2024-02-31', '14/07/1998', '9999-01-01', 5, true])(
    'refuses %j as a date and changes nothing',
    async (date) => {
      const response = await patch({ ids: ['1'], date, favorite: true });
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ code: 'invalidDate', message: 'Invalid date' });
      expect(state.execute).not.toHaveBeenCalled();
      expect(state.updateMany).not.toHaveBeenCalled();
    },
  );
  it('says so when none of the files is there', async () => {
    state.execute.mockResolvedValue(0);
    expect((await patch({ ids: ['1'], date: '1998-07-14' })).status).toBe(404);
    expect((await patch({ ids: ['1'], date: null })).status).toBe(404);
  });
});

describe('favorites for several files', () => {
  it.each([true, false])('sets favorite to %s on the caller’s own files only', async (favorite) => {
    const response = await patch({ ids: ['1', '2', '2'], favorite });
    expect(await response.json()).toEqual({ count: 2 });
    expect(state.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1n, 2n] }, user_id: 10n, deleted_at: null, live_photo_id: null },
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

it('refuses an unreadable request', async () => {
  const request = new Request('http://pixb.test/api', { method: 'PATCH', body: '{' });
  expect((await PATCH(request, { params: Promise.resolve({}) })).status).toBe(422);
});

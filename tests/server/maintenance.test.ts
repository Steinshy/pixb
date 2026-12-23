import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  rows: new Map<string, string>(),
  client: { query: vi.fn(), on: vi.fn(), removeListener: vi.fn(), release: vi.fn() },
  connect: vi.fn(),
  db: {
    session: { deleteMany: vi.fn() },
    authChallenge: { deleteMany: vi.fn() },
    passwordReset: { deleteMany: vi.fn() },
    user: { findMany: vi.fn() },
    media: { findMany: vi.fn(), update: vi.fn() },
    setting: { findMany: vi.fn(), upsert: vi.fn() },
    $transaction: vi.fn(),
  },
  staleUploads: vi.fn(),
  removeExpired: vi.fn(),
  rebuild: vi.fn(),
  scan: vi.fn(),
  captureDate: vi.fn(),
  mediaSize: vi.fn(),
  needsCopy: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: state.db,
  getDatabasePool: () => ({ connect: state.connect }),
}));
vi.mock('@/lib/server/logger', () => ({ logger: { info: state.info, error: state.error } }));
vi.mock('@/lib/server/tusStorage', () => ({ cleanupStaleTusUploads: state.staleUploads }));
vi.mock('@/lib/server/medias/cache', () => ({ rebuildUserCache: state.rebuild }));
vi.mock('@/lib/server/deletedFiles', () => ({ removeExpiredFiles: state.removeExpired }));
vi.mock('@/lib/server/orphanFiles', () => ({ scanOrphanFiles: state.scan }));
vi.mock('@/lib/server/medias/captureDate', () => ({ readCaptureDate: state.captureDate }));
vi.mock('@/lib/server/medias/dimensions', () => ({ readMediaSize: state.mediaSize }));
vi.mock('@/lib/server/medias/playback', () => ({ needsPlaybackCopy: state.needsCopy }));

const now = new Date('2026-11-03T12:00:00Z');
const keys = ['cleanup', 'usage', 'orphans', 'fileDetails', 'contents'].map(
  (job) => `maintenance.${job}.last_success`,
);

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  delete (globalThis as typeof globalThis & { pixbMaintenance?: unknown }).pixbMaintenance;
  vi.stubEnv('NEXT_PHASE', '');
  state.rows.clear();
  state.connect.mockResolvedValue(state.client);
  state.client.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes('pg_try_advisory_lock')
      ? [{ locked: true }]
      : sql.includes('pg_advisory_unlock')
        ? [{ unlocked: true }]
        : [],
  }));
  for (const table of [state.db.session, state.db.authChallenge, state.db.passwordReset])
    table.deleteMany.mockResolvedValue({ count: 2 });
  state.db.$transaction.mockImplementation(async (operations) => Promise.all(operations));
  state.db.setting.findMany.mockImplementation(async () =>
    [...state.rows].map(([key, value]) => ({ key, value })),
  );
  state.db.setting.upsert.mockImplementation(async ({ where, update }) => {
    state.rows.set(where.key, update.value);
    return update;
  });
  state.db.user.findMany.mockResolvedValue([]);
  state.db.media.findMany.mockResolvedValue([]);
  state.db.media.update.mockResolvedValue({});
  state.captureDate.mockResolvedValue(null);
  state.mediaSize.mockResolvedValue(null);
  state.needsCopy.mockResolvedValue(false);
  state.staleUploads.mockResolvedValue(3);
  state.removeExpired.mockResolvedValue(0);
  state.rebuild.mockResolvedValue(undefined);
  state.scan.mockResolvedValue({
    items: [{ relativePath: 'private-file-name' }],
    totalSize: 42,
    scannedFiles: 7,
    truncated: false,
  });
});

afterEach(async () => {
  const { stopMaintenanceSchedule } = await import('@/lib/server/maintenance');
  await stopMaintenanceSchedule();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('automatic maintenance', () => {
  it('cleans expired records, rebuilds usage in batches, reports orphans, and saves success', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.db.user.findMany
      .mockResolvedValueOnce([{ id: 1n }, { id: 2n }])
      .mockResolvedValueOnce([{ id: 3n }])
      .mockResolvedValueOnce([]);
    expect(await runMaintenance()).toEqual({
      status: 'completed',
      completed: ['cleanup', 'usage', 'orphans', 'fileDetails', 'contents'],
      failed: [],
    });
    for (const table of [state.db.session, state.db.authChallenge, state.db.passwordReset])
      expect(table.deleteMany).toHaveBeenCalledWith({ where: { expires_at: { lt: now } } });
    expect(state.staleUploads).toHaveBeenCalledOnce();
    expect(state.rebuild.mock.calls).toEqual([[1n], [2n], [3n]]);
    expect(state.db.user.findMany).toHaveBeenNthCalledWith(2, {
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 100,
      where: { id: { gt: 2n } },
    });
    expect(state.rows.size).toBe(5);
    expect(state.rows.get(keys[0])).toBe(now.toISOString());
    expect(state.info).toHaveBeenCalledWith(
      { files: 1, bytes: 42, scannedFiles: 7, truncated: false },
      expect.any(String),
    );
    expect(JSON.stringify(state.info.mock.calls)).not.toContain('private-file-name');
    expect(state.client.query).toHaveBeenLastCalledWith(
      'SELECT pg_advisory_unlock($1, $2) AS unlocked',
      expect.any(Array),
    );
    expect(state.client.release).toHaveBeenCalledWith(undefined);
  });

  it('persists cadence across reloads, reruns hourly cleanup, and permits an explicit force', async () => {
    const first = await import('@/lib/server/maintenance');
    await first.runMaintenance();
    vi.resetModules();
    const { runMaintenance } = await import('@/lib/server/maintenance');
    expect((await runMaintenance()).completed).toEqual([]);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect((await runMaintenance()).completed).toEqual(['cleanup', 'fileDetails', 'contents']);
    expect((await runMaintenance({ force: true })).completed).toEqual([
      'cleanup',
      'usage',
      'orphans',
      'fileDetails',
      'contents',
    ]);
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect((await runMaintenance()).completed).toEqual([
      'cleanup',
      'usage',
      'orphans',
      'fileDetails',
      'contents',
    ]);
  });

  it('does not mark a failed job successful and retries without blocking independent jobs', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.staleUploads.mockRejectedValueOnce(new Error('storage unavailable'));
    expect(await runMaintenance()).toEqual({
      status: 'completed',
      completed: ['usage', 'orphans', 'fileDetails', 'contents'],
      failed: ['cleanup'],
    });
    expect(state.rows.has(keys[0])).toBe(false);
    expect(state.error).toHaveBeenCalledWith(
      expect.objectContaining({ job: 'cleanup' }),
      expect.any(String),
    );
    expect((await runMaintenance()).completed).toEqual(['cleanup']);
  });

  it('skips when another process owns the lock', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.client.query.mockResolvedValueOnce({ rows: [{ locked: false }] });
    expect((await runMaintenance()).status).toBe('busy');
    expect(state.db.setting.findMany).not.toHaveBeenCalled();
    expect(state.client.query).toHaveBeenCalledTimes(1);
    expect(state.client.release).toHaveBeenCalledWith(undefined);
  });

  it('defers cleanup during active uploads without logging an error or delaying its next retry', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.staleUploads.mockResolvedValueOnce(null);

    expect(await runMaintenance()).toEqual({
      status: 'completed',
      completed: ['usage', 'orphans', 'fileDetails', 'contents'],
      failed: ['cleanup'],
    });
    expect(state.rows.has(keys[0])).toBe(false);
    expect(state.error).not.toHaveBeenCalled();
    expect(state.info).toHaveBeenCalledWith(expect.stringContaining('deferred'));

    vi.advanceTimersByTime(60_000);
    expect((await runMaintenance()).completed).toEqual(['cleanup']);
    expect(state.rows.get(keys[0])).toBe(new Date().toISOString());
  });

  it('does not save orphan-scan success after an unreadable directory and retries the scan', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.scan.mockRejectedValueOnce(
      Object.assign(new Error('Storage read failed'), { code: 'EIO' }),
    );

    expect(await runMaintenance()).toEqual({
      status: 'completed',
      completed: ['cleanup', 'usage', 'fileDetails', 'contents'],
      failed: ['orphans'],
    });
    expect(state.rows.has(keys[2])).toBe(false);
    expect((await runMaintenance()).completed).toEqual(['orphans']);
    expect(state.scan).toHaveBeenCalledTimes(2);
    expect(state.rows.get(keys[2])).toBe(now.toISOString());
  });

  it('prevents overlapping manual and scheduled runs in the same process', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    let finishConnect!: (value: typeof state.client) => void;
    state.connect.mockReturnValueOnce(
      new Promise((resolve) => {
        finishConnect = resolve;
      }),
    );
    const pending = runMaintenance();
    expect((await runMaintenance({ force: true })).status).toBe('busy');
    finishConnect(state.client);
    await pending;
    expect(state.connect).toHaveBeenCalledOnce();
  });

  it('destroys a connection when lock acquisition fails ambiguously', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    const failure = new Error('connection lost');
    state.client.query.mockRejectedValueOnce(failure);
    await expect(runMaintenance()).rejects.toThrow('connection lost');
    expect(state.client.release).toHaveBeenCalledWith(failure);
  });

  it('destroys a connection rather than returning an unreleased lock to the pool', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_advisory_unlock')) throw new Error('unlock failed');
      return { rows: [{ locked: true }] };
    });
    await runMaintenance();
    expect(state.client.release).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'unlock failed' }),
    );
  });

  it('aborts the run and destroys the connection after the lock connection errors', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.staleUploads.mockImplementationOnce(async () => {
      const onError = state.client.on.mock.calls.find(([event]) => event === 'error')![1];
      onError(new Error('socket closed'));
      return 3;
    });

    await expect(runMaintenance()).rejects.toThrow('Maintenance database lock connection was lost');
    expect(state.rows.size).toBe(0);
    expect(state.rebuild).not.toHaveBeenCalled();
    expect(state.client.query).not.toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      expect.any(Array),
    );
    expect(state.client.removeListener).toHaveBeenCalledWith('error', expect.any(Function));
    expect(state.client.release).toHaveBeenCalledWith(expect.any(Error));
  });

  it('destroys a connection when the server reports the lock was not released', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.client.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('pg_try_advisory_lock')
        ? [{ locked: true }]
        : sql.includes('pg_advisory_unlock')
          ? [{ unlocked: false }]
          : [],
    }));
    expect((await runMaintenance()).status).toBe('completed');
    expect(state.client.release).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Maintenance database lock could not be released' }),
    );
  });

  it.each([
    ['lock', 'Maintenance coordination failed'],
    ['unlock', 'Maintenance unlock failed'],
  ])(
    'destroys the connection when the %s query rejects with a non-Error',
    async (step, message) => {
      const { runMaintenance } = await import('@/lib/server/maintenance');
      state.client.query.mockImplementation(async (sql: string) => {
        if (sql.includes(step === 'lock' ? 'pg_try_advisory_lock' : 'pg_advisory_unlock'))
          throw 'raw failure';
        return { rows: [{ locked: true }] };
      });
      if (step === 'lock') await expect(runMaintenance()).rejects.toBe('raw failure');
      else await runMaintenance();
      expect(state.client.release).toHaveBeenCalledWith(expect.objectContaining({ message }));
    },
  );

  it('fails usage reconciliation on an unexpected rebuild error and saves no success', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.db.user.findMany.mockResolvedValueOnce([{ id: 1n }, { id: 2n }]);
    state.rebuild.mockRejectedValueOnce(new Error('database timeout'));
    expect(await runMaintenance()).toEqual({
      status: 'completed',
      completed: ['cleanup', 'orphans', 'fileDetails', 'contents'],
      failed: ['usage'],
    });
    expect(state.rebuild).toHaveBeenCalledOnce();
    expect(state.rows.has(keys[1])).toBe(false);
  });

  it('stops between users during shutdown, records nothing more, and still unlocks', async () => {
    const maintenance = await import('@/lib/server/maintenance');
    let stopped!: Promise<void>;
    state.db.user.findMany.mockResolvedValueOnce([{ id: 1n }, { id: 2n }]);
    state.rebuild.mockImplementationOnce(async () => {
      stopped = maintenance.stopMaintenanceSchedule();
    });

    expect(await maintenance.runMaintenance()).toEqual({
      status: 'completed',
      completed: ['cleanup'],
      failed: [],
    });
    await stopped;
    expect(state.rebuild).toHaveBeenCalledOnce();
    expect(state.scan).not.toHaveBeenCalled();
    expect(state.rows.has(keys[1])).toBe(false);
    expect(state.client.release).toHaveBeenCalledWith(undefined);
    expect((await maintenance.runMaintenance()).status).toBe('disabled');
  });

  it('stops before the next job when shutdown begins while saving a job', async () => {
    const maintenance = await import('@/lib/server/maintenance');
    let stopped!: Promise<void>;
    state.db.setting.upsert.mockImplementationOnce(async ({ where, update }) => {
      state.rows.set(where.key, update.value);
      stopped = maintenance.stopMaintenanceSchedule();
      return update;
    });

    expect(await maintenance.runMaintenance()).toEqual({
      status: 'completed',
      completed: ['cleanup'],
      failed: [],
    });
    await stopped;
    expect(state.db.user.findMany).not.toHaveBeenCalled();
    expect(state.scan).not.toHaveBeenCalled();
  });

  it('logs a scheduled run that fails instead of leaving the rejection unhandled', async () => {
    state.connect.mockRejectedValueOnce(new Error('database unavailable'));
    const { startMaintenanceSchedule } = await import('@/lib/server/maintenance');
    startMaintenanceSchedule();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.error).toHaveBeenCalledWith(
      { error: expect.objectContaining({ message: 'database unavailable' }) },
      'Automatic maintenance failed',
    );
  });

  it('tolerates a user deleted between batching and reconciliation', async () => {
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.db.user.findMany.mockResolvedValueOnce([{ id: 1n }]).mockResolvedValueOnce([]);
    state.rebuild.mockRejectedValueOnce(
      Object.assign(new Error('missing user'), { code: 'P2025' }),
    );
    expect((await runMaintenance()).failed).toEqual([]);
  });

  it('starts immediately, avoids duplicate timers across reloads, retries on ticks, and stops', async () => {
    const first = await import('@/lib/server/maintenance');
    first.startMaintenanceSchedule();
    vi.resetModules();
    const second = await import('@/lib/server/maintenance');
    second.startMaintenanceSchedule();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.connect).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.connect).toHaveBeenCalledTimes(2);
    await second.stopMaintenanceSchedule();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.connect).toHaveBeenCalledTimes(2);
  });

  it('reads each pending capture date and size once, falling back to the upload time', async () => {
    const uploaded = new Date('2026-05-01T08:00:00Z');
    const taken = new Date('2024-07-04T16:22:10Z');
    const pending = (id: bigint, mime: string) => ({
      id,
      file_data: `/storage/${id}`,
      mime_type: mime,
      created_at: uploaded,
    });
    state.db.media.findMany
      .mockResolvedValueOnce([pending(1n, 'image/heic'), pending(2n, 'video/quicktime')])
      .mockResolvedValueOnce([pending(3n, 'image/png')])
      .mockResolvedValueOnce([]);
    state.captureDate.mockImplementation(async (file: string) =>
      file === '/storage/1' ? taken : null,
    );
    state.mediaSize.mockImplementation(async (file: string) =>
      file === '/storage/2' ? { width: 1080, height: 1920 } : null,
    );
    state.needsCopy.mockImplementation(async (file: string) => file === '/storage/2');
    const { runMaintenance } = await import('@/lib/server/maintenance');
    expect((await runMaintenance()).completed).toContain('fileDetails');
    expect(state.db.media.findMany).toHaveBeenCalledWith({
      where: { captured_at: null },
      select: { id: true, file_data: true, mime_type: true, created_at: true },
      orderBy: { id: 'asc' },
      take: 100,
    });
    expect(state.captureDate.mock.calls).toEqual([
      ['/storage/1', 'image/heic'],
      ['/storage/2', 'video/quicktime'],
      ['/storage/3', 'image/png'],
    ]);
    expect(state.mediaSize.mock.calls).toEqual(state.captureDate.mock.calls);
    // Only still-pending rows are written: a file deleted meanwhile is never touched again.
    expect(state.db.media.update.mock.calls).toEqual([
      [
        {
          where: { id: 1n, captured_at: null },
          data: { captured_at: taken, width: undefined, height: undefined },
        },
      ],
      [
        {
          where: { id: 2n, captured_at: null },
          data: {
            captured_at: uploaded,
            width: 1080,
            height: 1920,
            // Only the video browsers can't play is queued for a copy, in the same write.
            jobs: { createMany: { data: [{ kind: 'playback' }], skipDuplicates: true } },
          },
        },
      ],
      [
        {
          where: { id: 3n, captured_at: null },
          data: { captured_at: uploaded, width: undefined, height: undefined },
        },
      ],
    ]);
    expect(state.info).toHaveBeenCalledWith({ files: 3 }, 'Capture dates and sizes read');
  });

  it('skips a file deleted while it was read, but reports any other failure', async () => {
    const file = { id: 1n, file_data: '/storage/1', mime_type: 'image/jpeg', created_at: now };
    const { runMaintenance } = await import('@/lib/server/maintenance');
    state.db.media.findMany.mockResolvedValueOnce([file]).mockResolvedValue([]);
    state.db.media.update.mockRejectedValueOnce(Object.assign(new Error(), { code: 'P2025' }));
    expect((await runMaintenance({ force: true })).completed).toContain('fileDetails');
    state.db.media.findMany.mockResolvedValueOnce([file]);
    state.db.media.update.mockRejectedValueOnce(new Error('connection lost'));
    expect((await runMaintenance({ force: true })).failed).toContain('fileDetails');
  });

  it('leaves remaining capture dates for the next run when shutting down', async () => {
    const { runMaintenance, stopMaintenanceSchedule } = await import('@/lib/server/maintenance');
    state.db.media.findMany.mockResolvedValue([
      { id: 1n, file_data: '/storage/1', mime_type: 'image/jpeg', created_at: now },
      { id: 2n, file_data: '/storage/2', mime_type: 'image/jpeg', created_at: now },
    ]);
    state.captureDate.mockImplementationOnce(async () => {
      void stopMaintenanceSchedule();
      return null;
    });
    const result = await runMaintenance({ force: true });
    expect(state.db.media.update).toHaveBeenCalledTimes(1);
    expect(result.completed).not.toContain('fileDetails');
    expect(state.rows.has(keys[3])).toBe(false);
  });

  it('does not schedule or run while generating the production build', async () => {
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    const { startMaintenanceSchedule, runMaintenance } = await import('@/lib/server/maintenance');
    startMaintenanceSchedule();
    expect((await runMaintenance()).status).toBe('disabled');
    expect(vi.getTimerCount()).toBe(0);
    expect(state.connect).not.toHaveBeenCalled();
  });
});

it('removes files deleted long ago for good, and stops when the server does', async () => {
  state.removeExpired.mockResolvedValue(4);
  const { runMaintenance, stopMaintenanceSchedule } = await import('@/lib/server/maintenance');
  expect((await runMaintenance()).completed).toContain('cleanup');
  expect(state.info).toHaveBeenCalledWith({ files: 4 }, expect.stringContaining('for good'));
  const stopping = state.removeExpired.mock.calls[0][0];
  expect(stopping()).toBe(false);
  await stopMaintenanceSchedule();
  expect(stopping()).toBe(true);
});

it('goes on reading file contents at the next poll when a run ends early', async () => {
  const { runMaintenance } = await import('@/lib/server/maintenance');
  state.db.media.findMany.mockImplementation(async ({ where }) => {
    // Reading takes longer than one run may last.
    if ('content_hash' in where) vi.setSystemTime(Date.now() + 6 * 60_000);
    return 'content_hash' in where ? [{ id: 1n, file_data: 'none' }] : [];
  });
  expect((await runMaintenance()).failed).toEqual(['contents']);
  state.db.media.findMany.mockResolvedValue([]);
  expect((await runMaintenance()).completed).toEqual(['contents']);
  expect(state.error).not.toHaveBeenCalled();
});

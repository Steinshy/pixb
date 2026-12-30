import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = {
  id: bigint;
  media_id: bigint;
  kind: string;
  attempts: number;
  run_after: Date;
  lease_id: string | null;
  locked_until: Date | null;
  last_error: string | null;
  progress: number | null;
  failed_at: Date | null;
};
type Where = Record<string, unknown>;

// An in-memory media_jobs table that applies the same filters as the real queries.
const db = vi.hoisted(() => {
  const rows: Row[] = [];
  const files = new Map<bigint, { file_data: string; mime_type: string }>();
  const matches = (row: Row, where: Where): boolean =>
    Object.entries(where).every(([key, condition]) => {
      if (key === 'OR') return (condition as Where[]).some((part) => matches(row, part));
      const value = row[key as keyof Row];
      if (condition === null) return value === null;
      if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
        const c = condition as { lte?: Date; lt?: Date; in?: unknown[] };
        if (c.in) return c.in.includes(value);
        if (value === null) return false;
        if (c.lte) return (value as Date) <= c.lte;
        if (c.lt) return (value as Date) < c.lt;
      }
      return value === condition;
    });
  const select = (row: Row) => ({ ...row });
  return {
    rows,
    files,
    hooks: { beforeUpdate: undefined as undefined | ((row: Row) => void) },
    client: {
      mediaJob: {
        findFirst: vi.fn(async ({ where }: { where: Where }) => {
          const found = rows
            .filter((row) => matches(row, where))
            .sort((a, b) => +a.run_after - +b.run_after || Number(a.id - b.id))[0];
          return found ? select(found) : null;
        }),
        updateMany: vi.fn(
          async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
            let count = 0;
            for (const row of rows) {
              db.hooks.beforeUpdate?.(row);
              if (!matches(row, where)) continue;
              for (const [key, value] of Object.entries(data)) {
                const step = value as { increment?: number; decrement?: number } | null;
                const delta =
                  step?.increment ?? (step?.decrement === undefined ? undefined : -step.decrement);
                (row as Record<string, unknown>)[key] =
                  delta !== undefined ? (row[key as keyof Row] as number) + delta : value;
              }
              count++;
            }
            return { count };
          },
        ),
        deleteMany: vi.fn(async ({ where }: { where: Where }) => {
          const before = rows.length;
          for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) rows.splice(i, 1);
          return { count: before - rows.length };
        }),
      },
      media: {
        findUnique: vi.fn(
          async ({ where }: { where: { id: bigint } }) => files.get(where.id) ?? null,
        ),
      },
    },
  };
});
const preview = vi.hoisted(() => vi.fn());
const playback = vi.hoisted(() => vi.fn());
const text = vi.hoisted(() => vi.fn());
const removeDerivatives = vi.hoisted(() => vi.fn());
const log = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: db.client }));
vi.mock('@/lib/server/logger', () => ({ logger: log }));
vi.mock('@/lib/server/medias/storage', () => ({
  generateMediaPreview: preview,
  deleteMediaDerivatives: removeDerivatives,
}));
vi.mock('@/lib/server/medias/documentText', () => ({ saveDocumentText: text }));
vi.mock('@/lib/server/medias/playback', () => ({ createPlaybackCopy: playback }));

function job(id: bigint, overrides: Partial<Row> = {}): Row {
  const row: Row = {
    id,
    media_id: id,
    kind: 'preview',
    attempts: 0,
    run_after: new Date(Date.now() - 1000),
    lease_id: null,
    locked_until: null,
    last_error: null,
    progress: null,
    failed_at: null,
    ...overrides,
  };
  db.rows.push(row);
  db.files.set(
    row.media_id,
    row.kind === 'playback'
      ? { file_data: `/storage/${id}.mov`, mime_type: 'video/quicktime' }
      : { file_data: `/storage/${id}.jpg`, mime_type: 'image/jpeg' },
  );
  return row;
}
async function until(condition: () => boolean) {
  for (let i = 0; i < 200 && !condition(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(condition()).toBe(true);
}
let jobs: typeof import('@/lib/server/medias/jobs');

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  delete (globalThis as { pixbMediaJobs?: unknown }).pixbMediaJobs;
  vi.stubEnv('NEXT_PHASE', '');
  db.rows.length = 0;
  db.files.clear();
  db.hooks.beforeUpdate = undefined;
  preview.mockResolvedValue(undefined);
  playback.mockResolvedValue(undefined);
  jobs = await import('@/lib/server/medias/jobs');
});
afterEach(async () => {
  await jobs.stopMediaJobs();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('persistent media jobs', () => {
  it('makes the preview of every waiting file and removes finished jobs', async () => {
    job(1n);
    job(2n);
    jobs.startMediaJobs();
    await until(() => db.rows.length === 0);
    expect(preview.mock.calls.sort()).toEqual([
      ['/storage/1.jpg', 'image/jpeg'],
      ['/storage/2.jpg', 'image/jpeg'],
    ]);
  });

  it('runs at most two jobs at once and finishes them before stopping', async () => {
    const release: Array<() => void> = [];
    preview.mockImplementation(() => new Promise<void>((resolve) => release.push(resolve)));
    for (const id of [1n, 2n, 3n]) job(id);
    jobs.startMediaJobs();
    await until(() => release.length === 2);
    await new Promise((r) => setTimeout(r, 20));
    expect(release).toHaveLength(2);
    const stopped = jobs.stopMediaJobs();
    release.splice(0).forEach((resolve) => resolve());
    await stopped;
    // The two running jobs finished; the third waits for the next start, untouched.
    expect(db.rows.map((row) => row.id)).toEqual([3n]);
    expect(db.rows[0].lease_id).toBeNull();
  });

  it('starts new work at once when woken instead of at the next poll', async () => {
    jobs.startMediaJobs();
    await new Promise((r) => setTimeout(r, 20));
    job(7n);
    jobs.wakeMediaJobs();
    await until(() => db.rows.length === 0);
    expect(preview).toHaveBeenCalledWith('/storage/7.jpg', 'image/jpeg');
  });

  it('retries a failed job later with the error kept, without running it again early', async () => {
    preview.mockRejectedValue(new Error(`ffmpeg exited with code 1: ${'x'.repeat(600)}`));
    const row = job(1n);
    const start = Date.now();
    jobs.startMediaJobs();
    await until(() => row.attempts === 1 && row.lease_id === null);
    expect(row.last_error).toHaveLength(500);
    expect(+row.run_after - start).toBeGreaterThanOrEqual(30_000);
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ mediaId: '1', kind: 'preview', attempts: 1 }),
      'Media job failed; it will be retried',
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(preview).toHaveBeenCalledOnce();
  });

  it('marks a job failed after the fifth attempt and never runs it again', async () => {
    preview.mockRejectedValue(new Error('broken file'));
    const row = job(1n, { attempts: 4, progress: 40 });
    jobs.startMediaJobs();
    await until(() => row.failed_at !== null);
    expect(row).toMatchObject({
      attempts: 5,
      lease_id: null,
      locked_until: null,
      progress: null,
      last_error: 'broken file',
    });
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ mediaId: '1', attempts: 5 }),
      'Media job failed for good; the original stays available as it is',
    );
    jobs.wakeMediaJobs();
    await new Promise((r) => setTimeout(r, 30));
    expect(preview).toHaveBeenCalledOnce();
    expect(db.rows).toEqual([row]);
  });

  it('makes playable copies on a worker of their own, so previews never wait behind one', async () => {
    const copies: Array<() => void> = [];
    const previews: Array<() => void> = [];
    playback.mockImplementation(() => new Promise<void>((resolve) => copies.push(resolve)));
    preview.mockImplementation(() => new Promise<void>((resolve) => previews.push(resolve)));
    job(1n, { kind: 'playback' });
    job(2n, { kind: 'playback' });
    for (const id of [3n, 4n, 5n]) job(id);
    jobs.startMediaJobs();
    // One copy at a time, while both preview slots stay free for previews.
    await until(() => copies.length === 1 && previews.length === 2);
    await new Promise((r) => setTimeout(r, 20));
    expect(copies).toHaveLength(1);
    expect(playback).toHaveBeenCalledWith(
      '/storage/1.mov',
      'video/quicktime',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    copies.splice(0).forEach((resolve) => resolve());
    await until(() => copies.length === 1);
    copies.splice(0).forEach((resolve) => resolve());
    previews.splice(0).forEach((resolve) => resolve());
    await until(() => previews.length === 1);
    previews.splice(0).forEach((resolve) => resolve());
    await until(() => db.rows.length === 0);
  });

  it('saves progress and renews the lease while a long copy runs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let report: ((percent: number) => void) | undefined;
    let finish: (() => void) | undefined;
    playback.mockImplementation(
      (_path: string, _mime: string, work: { onProgress: (percent: number) => void }) =>
        new Promise<void>((resolve) => {
          report = work.onProgress;
          finish = resolve;
        }),
    );
    const row = job(1n, { kind: 'playback' });
    jobs.startMediaJobs();
    await until(() => report !== undefined);
    const firstLease = row.locked_until as Date;
    report?.(42);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(row.progress).toBe(42);
    expect(+(row.locked_until as Date)).toBeGreaterThan(+firstLease);
    finish?.();
    await until(() => db.rows.length === 0);
  });

  it("shows a reclaimed copy starting over, not the dead run's last percentage", async () => {
    let finish: (() => void) | undefined;
    playback.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const row = job(1n, {
      kind: 'playback',
      attempts: 1,
      progress: 37,
      lease_id: 'dead-worker',
      locked_until: new Date(Date.now() - 1),
    });
    jobs.startMediaJobs();
    await until(() => finish !== undefined);
    expect(row).toMatchObject({ attempts: 2, progress: null });
    finish?.();
    await until(() => db.rows.length === 0);
  });

  it('stops a running copy on shutdown without counting it as an attempt', async () => {
    playback.mockImplementation(
      (_path: string, _mime: string, work: { signal: AbortSignal }) =>
        new Promise<void>((_resolve, reject) =>
          work.signal.addEventListener('abort', () => reject(new Error('Playable copy stopped'))),
        ),
    );
    const row = job(1n, { kind: 'playback', attempts: 2 });
    jobs.startMediaJobs();
    await until(() => playback.mock.calls.length === 1);
    expect(row.attempts).toBe(3);
    await jobs.stopMediaJobs();
    expect(row).toMatchObject({ attempts: 2, lease_id: null, locked_until: null, failed_at: null });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('stops at once when the stop comes while its workers look for work', async () => {
    let answer: (row: null) => void = () => {};
    const nothing = new Promise<null>((resolve) => (answer = resolve));
    const { findFirst } = db.client.mediaJob;
    for (let i = 0; i < 4; i++) findFirst.mockImplementationOnce(() => nothing);
    jobs.startMediaJobs();
    await until(() => findFirst.mock.calls.length === 4);
    const stopped = jobs.stopMediaJobs().then(() => 'stopped');
    answer(null);
    // Well under the 5 s between two polls.
    const late = new Promise((resolve) => setTimeout(resolve, 1000, 'still waiting'));
    expect(await Promise.race([stopped, late])).toBe('stopped');
  });

  it('resumes a job whose worker died, once its lease has lapsed', async () => {
    const lapsed = job(1n, {
      attempts: 1,
      lease_id: 'dead-worker',
      locked_until: new Date(Date.now() - 1),
    });
    const held = job(2n, {
      attempts: 1,
      lease_id: 'live-worker',
      locked_until: new Date(Date.now() + 60_000),
    });
    jobs.startMediaJobs();
    await until(() => !db.rows.includes(lapsed));
    await new Promise((r) => setTimeout(r, 20));
    expect(preview).toHaveBeenCalledExactlyOnceWith('/storage/1.jpg', 'image/jpeg');
    expect(db.rows).toEqual([held]);
  });

  it('never deletes a job another worker has taken over in the meantime', async () => {
    const row = job(1n);
    preview.mockImplementation(async () => {
      // The lease lapsed and another worker reclaimed the job while this run was slow.
      row.lease_id = 'other-worker';
    });
    jobs.startMediaJobs();
    await until(() => preview.mock.calls.length === 1);
    await new Promise((r) => setTimeout(r, 20));
    expect(db.rows).toEqual([row]);
    // The file still exists, so what was made for it stays.
    expect(removeDerivatives).not.toHaveBeenCalled();
  });

  it('skips a job another worker claimed first', async () => {
    const row = job(1n);
    db.hooks.beforeUpdate = (target) => {
      if (target === row && !target.lease_id) {
        Object.assign(target, {
          lease_id: 'faster-worker',
          locked_until: new Date(Date.now() + 60_000),
        });
      }
    };
    jobs.startMediaJobs();
    await new Promise((r) => setTimeout(r, 30));
    expect(preview).not.toHaveBeenCalled();
    expect(row.lease_id).toBe('faster-worker');
  });

  it('reads documents for search', async () => {
    job(4n, { kind: 'text' });
    jobs.startMediaJobs();
    await until(() => db.rows.length === 0);
    expect(text).toHaveBeenCalledWith(expect.objectContaining({ file_data: '/storage/4.jpg' }));
  });

  it('keeps the reason of a failure that is no Error', async () => {
    preview.mockRejectedValue('out of memory');
    const row = job(1n);
    jobs.startMediaJobs();
    await until(() => row.last_error !== null);
    expect(row.last_error).toBe('out of memory');
  });

  it('carries on when renewing the lease fails once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let finish: (() => void) | undefined;
    playback.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    job(1n, { kind: 'playback' });
    jobs.startMediaJobs();
    await until(() => finish !== undefined);
    const error = new Error('connection reset');
    db.client.mediaJob.updateMany.mockRejectedValueOnce(error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(log.warn).toHaveBeenCalledWith(
      { error, kind: 'playback' },
      'Media job heartbeat failed',
    );
    finish?.();
    await until(() => db.rows.length === 0);
    expect(playback).toHaveBeenCalledOnce();
  });

  it('takes no job when it stops while waiting for its turn', async () => {
    const slots = await import('@/lib/server/medias/previews');
    await slots.acquirePreviewSlot();
    await slots.acquirePreviewSlot();
    const row = job(1n);
    jobs.startMediaJobs();
    await new Promise((r) => setTimeout(r, 20));
    const stopped = jobs.stopMediaJobs();
    slots.releasePreviewSlot();
    slots.releasePreviewSlot();
    await stopped;
    expect(preview).not.toHaveBeenCalled();
    expect(row).toMatchObject({ attempts: 0, lease_id: null });
  });

  it('leaves a worn-out job to the worker that settled it first', async () => {
    const row = job(1n, { attempts: 5 });
    db.hooks.beforeUpdate = (target) => {
      target.failed_at ??= new Date(0);
    };
    jobs.startMediaJobs();
    await until(() => row.failed_at !== null);
    await new Promise((r) => setTimeout(r, 20));
    expect(row.failed_at).toEqual(new Date(0));
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('gives up on a file that took the server down on every attempt', async () => {
    const row = job(1n, {
      kind: 'playback',
      attempts: 5,
      progress: 60,
      lease_id: 'dead-worker',
      locked_until: new Date(Date.now() - 1),
    });
    const next = job(2n, { kind: 'playback' });
    jobs.startMediaJobs();
    await until(() => !db.rows.includes(next));
    expect(playback).toHaveBeenCalledOnce();
    expect(row).toMatchObject({ attempts: 5, lease_id: null, locked_until: null, progress: null });
    expect(row.failed_at).toBeInstanceOf(Date);
  });

  it('is free again within a minute of its worker dying', async () => {
    let finish: (() => void) | undefined;
    playback.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const row = job(1n, { kind: 'playback' });
    jobs.startMediaJobs();
    await until(() => finish !== undefined);
    expect(+(row.locked_until as Date) - Date.now()).toBeLessThanOrEqual(60_000);
    finish?.();
    await until(() => db.rows.length === 0);
  });

  it('stops a running copy when its file is deleted, and removes what it left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    playback.mockImplementation(
      (_path: string, _mime: string, work: { signal: AbortSignal }) =>
        new Promise<void>((_resolve, reject) =>
          work.signal.addEventListener('abort', () => reject(new Error('Playable copy stopped'))),
        ),
    );
    job(1n, { kind: 'playback' });
    jobs.startMediaJobs();
    await until(() => playback.mock.calls.length === 1);
    db.rows.length = 0;
    db.files.clear();
    await vi.advanceTimersByTimeAsync(5_000);
    await until(() => removeDerivatives.mock.calls.length === 1);
    expect(removeDerivatives).toHaveBeenCalledWith('/storage/1.mov');
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('removes a copy that finished just after its file was deleted', async () => {
    playback.mockImplementation(async () => {
      db.rows.length = 0;
      db.files.clear();
    });
    job(1n, { kind: 'playback' });
    jobs.startMediaJobs();
    await until(() => removeDerivatives.mock.calls.length === 1);
    expect(removeDerivatives).toHaveBeenCalledWith('/storage/1.mov');
  });

  it('drops the job of a file deleted before it ran', async () => {
    job(1n);
    db.files.clear();
    jobs.startMediaJobs();
    await until(() => db.rows.length === 0);
    expect(preview).not.toHaveBeenCalled();
  });

  it('has nothing to remove when the file and its job were deleted together', async () => {
    job(1n);
    db.client.media.findUnique.mockImplementationOnce(async () => {
      db.rows.length = 0;
      return null;
    });
    jobs.startMediaJobs();
    await until(() => db.client.mediaJob.deleteMany.mock.calls.length === 1);
    await jobs.stopMediaJobs();
    expect(preview).not.toHaveBeenCalled();
    expect(removeDerivatives).not.toHaveBeenCalled();
  });

  it('keeps polling after the database was briefly unreachable', async () => {
    db.client.mediaJob.findFirst.mockRejectedValueOnce(new Error('connection refused'));
    jobs.startMediaJobs();
    await until(() => log.error.mock.calls.length === 1);
    job(1n);
    jobs.wakeMediaJobs();
    await until(() => db.rows.length === 0);
  });

  it('starts only once, and not while the production build runs', async () => {
    jobs.startMediaJobs();
    jobs.startMediaJobs();
    await new Promise((r) => setTimeout(r, 20));
    // Two preview workers, one for playback and one for text, polling an empty queue.
    expect(db.client.mediaJob.findFirst).toHaveBeenCalledTimes(4);
    await jobs.stopMediaJobs();
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    db.client.mediaJob.findFirst.mockClear();
    jobs.startMediaJobs();
    await new Promise((r) => setTimeout(r, 20));
    expect(db.client.mediaJob.findFirst).not.toHaveBeenCalled();
  });
});

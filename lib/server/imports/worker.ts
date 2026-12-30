import { setTimeout as sleep } from 'node:timers/promises';
import type { Import, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { decrypt } from '@/lib/server/encryption';
import { connectImmich, ImmichError } from '@/lib/server/imports/immich';
import { ImportStopped, resumeProgress } from '@/lib/server/imports/progress';
import { runImport } from '@/lib/server/imports/run';
import { getInstanceSettings, invalidateSettingsCache } from '@/lib/server/instance';
import {
  dueAndFree,
  idle,
  keepLease,
  MAX_ATTEMPTS,
  newLease,
  RELEASED,
  retryDelay,
} from '@/lib/server/lease';
import { logger } from '@/lib/server/logger';
import { storageFailure } from '@/lib/server/storageStatus';
import type { ImportFailure } from '@/types/import';

// Imports the server carries out by itself, one at a time for everyone, so a big one never takes
// the network or the disk for itself. The `imports` row says how far it got; it survives restarts.

const POLL_MS = 5_000;
const DROP_WAIT_MS = 2_000;

type WorkerState = {
  loop?: Promise<void>;
  waiters: Set<() => void>;
  abort?: AbortController;
  /** The import at work, to stop it without waiting for its next heartbeat. */
  current?: { userId: bigint; cancel: AbortController; ended: Promise<void> };
};
const runtime = globalThis as typeof globalThis & { pixbImports?: WorkerState };
const state = (runtime.pixbImports ??= { waiters: new Set() });

/** Starts a new import now instead of at the next poll. */
export function wakeImports(): void {
  for (const wake of [...state.waiters]) wake();
}

/** Stops the work of an import that was just cancelled, and waits a moment for its last numbers. */
export async function dropImport(userId: bigint): Promise<void> {
  const { current } = state;
  if (current?.userId !== userId) return;
  current.cancel.abort();
  // A large file being put away can't be interrupted; the answer doesn't wait for that.
  await Promise.race([current.ended, sleep(DROP_WAIT_MS, undefined, { ref: false })]);
}

/** Every way an import can end forgets its key. */
const ended = (outcome: 'done' | 'failed', error: ImportFailure | null = null) => ({
  ...RELEASED,
  state: outcome,
  error,
  secret: null,
  finished_at: new Date(),
});

// As for media jobs, a compare-and-set: only a row that is still free is won.
async function claim(): Promise<Import | null | undefined> {
  const free = { state: 'running', ...dueAndFree(new Date()) } satisfies Prisma.ImportWhereInput;
  const candidate = await prisma.import.findFirst({
    where: free,
    orderBy: [{ run_after: 'asc' }, { id: 'asc' }],
    select: { id: true, attempts: true },
  });
  if (!candidate) return null;
  const where = { id: candidate.id, ...free };
  if (candidate.attempts >= MAX_ATTEMPTS) {
    // The server went down during every attempt, so none of them could say so.
    await prisma.import.updateMany({ where, data: ended('failed', 'interrupted') });
    return undefined;
  }
  const lease = newLease();
  const { count } = await prisma.import.updateMany({ where, data: lease });
  if (!count) return undefined;
  return prisma.import.findFirst({
    where: { id: candidate.id, lease_id: lease.lease_id },
  });
}

/** Why it can't go on for good, or null when a later try may work. */
function finalFailure(error: unknown, lastTry: boolean): ImportFailure | null {
  if (error instanceof ImportStopped) return error.code;
  if (error instanceof ImmichError && error.code !== 'unreachable' && error.code !== 'notFound')
    return error.code === 'tooLarge' || error.code === 'invalidAddress'
      ? 'interrupted'
      : error.code;
  if (storageFailure(error)?.code === 'storageFull') return 'storageFull';
  if (!lastTry) return null;
  return error instanceof ImmichError ? 'unreachable' : 'interrupted';
}

function readKey(secret: string | null): string {
  try {
    return decrypt(secret ?? '');
  } catch {
    // The server's own encryption key was replaced: the person has to enter theirs again.
    throw new ImportStopped('keyRefused');
  }
}

async function run(job: Import, stop: AbortSignal, cancelled: AbortSignal): Promise<void> {
  const owned = { id: job.id, lease_id: job.lease_id };
  const progress = resumeProgress(job);
  const lease = keepLease(
    (renewed) =>
      prisma.import.updateMany({ where: owned, data: { ...renewed, ...progress.live() } }),
    (error) => logger.warn({ error }, 'Import heartbeat failed'),
  );
  const signal = AbortSignal.any([stop, lease.lost, cancelled]);
  try {
    // Read from the database, not from the cache of up to a minute ago.
    invalidateSettingsCache();
    if ((await getInstanceSettings()).immichUrl !== job.address)
      throw new ImportStopped('addressChanged');
    const immich = await connectImmich(job.address, readKey(job.secret), signal);
    await runImport(job, immich, progress, {
      signal,
      save: async () => {
        await prisma.import.updateMany({
          where: owned,
          data: { ...progress.live(), ...progress.position() },
        });
      },
    });
    await prisma.import.updateMany({
      where: owned,
      data: { ...progress.live(), ...progress.position(), ...ended('done') },
    });
  } catch (error) {
    if (cancelled.aborted) {
      const { total, added, existing, failed, problems } = progress.live();
      await prisma.import.updateMany({
        where: { id: job.id, state: 'cancelled' },
        data: { total, added, existing, failed, problems },
      });
      return;
    }
    // Ended elsewhere, or replaced by another import: the row is no longer ours to change.
    if (lease.lost.aborted) return;
    if (stop.aborted) {
      // Stopped by shutdown, which is no failed attempt.
      const attempts = progress.moved() ? 0 : job.attempts - 1;
      await prisma.import.updateMany({ where: owned, data: { ...RELEASED, attempts } });
      return;
    }
    const attempts = progress.moved() ? 1 : job.attempts;
    const failure = finalFailure(error, attempts >= MAX_ATTEMPTS);
    await prisma.import.updateMany({
      where: owned,
      data: failure
        ? { ...progress.live(), ...progress.position(), ...ended('failed', failure) }
        : { ...RELEASED, attempts, run_after: new Date(Date.now() + retryDelay(attempts)) },
    });
    // The code is enough for what Immich did; anything else is ours to look into.
    if (failure) logger.warn({ importId: job.id.toString(), failure }, 'Import ended early');
    else
      logger.warn(
        { importId: job.id.toString(), attempts, error },
        'Import interrupted; it will carry on',
      );
  } finally {
    lease.stop();
  }
}

async function worker(stop: AbortSignal): Promise<void> {
  while (!stop.aborted) {
    let job: Import | null | undefined = null;
    try {
      job = await claim();
      if (job) {
        const cancel = new AbortController();
        const ended = run(job, stop, cancel.signal);
        state.current = { userId: job.user_id, cancel, ended: ended.catch(() => {}) };
        await ended;
      }
    } catch (error) {
      logger.error({ error }, 'Import worker could not reach the database');
      job = null;
    } finally {
      state.current = undefined;
    }
    if (job === null && !stop.aborted) await idle(state.waiters, POLL_MS);
  }
}

export function startImports(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build' || state.loop) return;
  state.abort = new AbortController();
  state.loop = worker(state.abort.signal);
}

/** Stops where it is; the import carries on after a restart. */
export async function stopImports(): Promise<void> {
  state.abort?.abort();
  wakeImports();
  await state.loop;
  state.loop = undefined;
}

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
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
import { acquirePreviewSlot, releasePreviewSlot } from '@/lib/server/medias/previews';
import { saveDocumentText } from '@/lib/server/medias/documentText';
import { createPlaybackCopy, type PlaybackWork } from '@/lib/server/medias/playback';
import { deleteMediaDerivatives, generateMediaPreview } from '@/lib/server/medias/storage';

// Background media work that survives restarts. A `media_jobs` row is pending work; finishing
// deletes it, and failing for good marks it failed (the viewer reads that). Preview workers share
// the preview slots with on-demand requests, so they never take more CPU than previews did, and
// on-demand generation stays the fallback. Playable video copies get one worker of their own, so
// a long transcode never holds up thumbnails; so does reading documents for search.

export type MediaJobKind = 'preview' | 'playback' | 'text';
type MediaFile = { id: bigint; user_id: bigint; file_data: string; mime_type: string };
const handlers: Record<MediaJobKind, (media: MediaFile, work: PlaybackWork) => Promise<void>> = {
  preview: (media) => generateMediaPreview(media.file_data, media.mime_type),
  playback: (media, work) => createPlaybackCopy(media.file_data, media.mime_type, work),
  text: (media) => saveDocumentText(media),
};
type Lane = { kinds: MediaJobKind[]; workers: number; slots: boolean };
const LANES: Lane[] = [
  { kinds: ['preview'], workers: 2, slots: true },
  { kinds: ['playback'], workers: 1, slots: false },
  { kinds: ['text'], workers: 1, slots: false },
];

const POLL_MS = 5_000;

type WorkerState = {
  loops: Promise<void>[];
  waiters: Set<() => void>;
  stopping: boolean;
  abort?: AbortController;
};
const runtime = globalThis as typeof globalThis & { pixbMediaJobs?: WorkerState };
const state = (runtime.pixbMediaJobs ??= { loops: [], waiters: new Set(), stopping: false });
const disabled = () => process.env.NEXT_PHASE === 'phase-production-build';

// Jobs are created together with their media (lib/server/medias/create.ts), in the same insert.

/** Lets idle workers pick up new work now instead of at their next poll. */
export function wakeMediaJobs(): void {
  for (const wake of [...state.waiters]) wake();
}

type Claimed = { id: bigint; media_id: bigint; kind: string; attempts: number; lease_id: string };

// Leases the oldest due job. A compare-and-set: only a job still free when it is updated is won,
// so two workers never hold the same one. `undefined` means this one was not won: look again.
async function claim(kinds: MediaJobKind[]): Promise<Claimed | null | undefined> {
  const now = new Date();
  const free = {
    kind: { in: kinds },
    failed_at: null,
    ...dueAndFree(now),
  } satisfies Prisma.MediaJobWhereInput;
  const candidate = await prisma.mediaJob.findFirst({
    where: free,
    orderBy: [{ run_after: 'asc' }, { id: 'asc' }],
    select: { id: true, attempts: true },
  });
  if (!candidate) return null;
  if (candidate.attempts >= MAX_ATTEMPTS) {
    // A failed attempt records itself; one that took the whole server down (out of memory) can't.
    // Its lapsed lease is the only trace, so the limit is enforced here too.
    const { count } = await prisma.mediaJob.updateMany({
      where: { id: candidate.id, ...free },
      data: {
        ...RELEASED,
        progress: null,
        last_error: 'The server stopped during every attempt',
        failed_at: now,
      },
    });
    if (count)
      logger.warn({ jobId: candidate.id.toString() }, 'Media job given up: its worker kept dying');
    return undefined;
  }
  const lease = newLease();
  const { count } = await prisma.mediaJob.updateMany({
    where: { id: candidate.id, ...free },
    data: {
      ...lease,
      // A reclaimed job starts over; the last run's percentage no longer holds.
      progress: null,
    },
  });
  if (count === 0) return undefined;
  return prisma.mediaJob.findFirst({
    where: { id: candidate.id, lease_id: lease.lease_id },
    select: { id: true, media_id: true, kind: true, attempts: true, lease_id: true },
  }) as Promise<Claimed | null>;
}

async function run(job: Claimed, signal: AbortSignal): Promise<void> {
  const owned = { id: job.id, lease_id: job.lease_id };
  const media = await prisma.media.findUnique({
    where: { id: job.media_id },
    select: { id: true, user_id: true, file_data: true, mime_type: true },
  });
  // What finished after its file was deleted would stay behind for good.
  const removeLeftovers = async () => {
    if (!media) return;
    const kept = await prisma.media.findUnique({
      where: { id: job.media_id },
      select: { id: true },
    });
    if (!kept) await deleteMediaDerivatives(media.file_data);
  };
  // Renews the lease and saves the latest progress while the job runs.
  let progress: number | undefined;
  let saved: number | undefined;
  const lease = keepLease(
    (renewed) => {
      const data = { ...renewed, ...(progress !== saved && { progress }) };
      saved = progress;
      return prisma.mediaJob.updateMany({ where: owned, data });
    },
    (error) => logger.warn({ error, kind: job.kind }, 'Media job heartbeat failed'),
  );
  try {
    // A deleted file takes its jobs with it; this only covers the moment in between.
    if (media)
      await handlers[job.kind as MediaJobKind](media, {
        signal: AbortSignal.any([signal, lease.lost]),
        onProgress: (percent) => {
          progress = percent;
        },
      });
    const { count } = await prisma.mediaJob.deleteMany({ where: owned });
    if (count === 0) await removeLeftovers();
  } catch (error) {
    if (signal.aborted) {
      // Stopped by shutdown, not failed: it starts over after the restart, attempt not counted.
      await prisma.mediaJob.updateMany({
        where: owned,
        data: { ...RELEASED, progress: null, attempts: { decrement: 1 } },
      });
      return;
    }
    const final = job.attempts >= MAX_ATTEMPTS;
    const { count } = await prisma.mediaJob.updateMany({
      where: owned,
      data: {
        ...RELEASED,
        progress: null,
        last_error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        ...(final
          ? { failed_at: new Date() }
          : { run_after: new Date(Date.now() + retryDelay(job.attempts)) }),
      },
    });
    if (count === 0) {
      // Stopped because it is no longer ours, which is no failure.
      await removeLeftovers();
      return;
    }
    logger.warn(
      { error, mediaId: job.media_id.toString(), kind: job.kind, attempts: job.attempts },
      final
        ? 'Media job failed for good; the original stays available as it is'
        : 'Media job failed; it will be retried',
    );
  } finally {
    lease.stop();
  }
}

async function worker(lane: Lane, signal: AbortSignal): Promise<void> {
  while (!state.stopping) {
    let job: Claimed | null | undefined = null;
    if (lane.slots) await acquirePreviewSlot();
    try {
      if (state.stopping) break;
      job = await claim(lane.kinds);
      if (job) await run(job, signal);
    } catch (error) {
      // The database may be briefly unavailable; the next poll tries again.
      logger.error({ error }, 'Media job worker could not reach the queue');
    } finally {
      if (lane.slots) releasePreviewSlot();
    }
    // A stop that came while looking for work has already woken everyone: don't wait for a poll.
    if (job === null && !state.stopping) await idle(state.waiters, POLL_MS);
  }
}

export function startMediaJobs(): void {
  if (disabled() || state.loops.length) return;
  state.stopping = false;
  const abort = (state.abort = new AbortController());
  state.loops = LANES.flatMap((lane) =>
    Array.from({ length: lane.workers }, () => worker(lane, abort.signal)),
  );
}

/** Stops taking new work and stops running jobs; unfinished ones start over after a restart. */
export async function stopMediaJobs(): Promise<void> {
  state.stopping = true;
  state.abort?.abort();
  wakeMediaJobs();
  await Promise.all(state.loops);
  state.loops = [];
}

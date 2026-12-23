import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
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
// A worker renews its lease while it works, so a lapsed lease means the worker is gone. Twelve
// missed heartbeats: long enough for a database hiccup, short enough to resume soon after a crash.
const LEASE_MS = 60_000;
const HEARTBEAT_MS = 5_000;
const MAX_ATTEMPTS = 5;
// 30 s, 1 min, 2 min, 4 min between attempts.
const retryDelay = (attempt: number) => Math.min(30_000 * 2 ** (attempt - 1), 60 * 60_000);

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
    run_after: { lte: now },
    OR: [{ locked_until: null }, { locked_until: { lt: now } }],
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
        lease_id: null,
        locked_until: null,
        progress: null,
        last_error: 'The server stopped during every attempt',
        failed_at: now,
      },
    });
    if (count)
      logger.warn({ jobId: candidate.id.toString() }, 'Media job given up: its worker kept dying');
    return undefined;
  }
  const lease = randomUUID();
  const { count } = await prisma.mediaJob.updateMany({
    where: { id: candidate.id, ...free },
    data: {
      lease_id: lease,
      locked_until: new Date(now.getTime() + LEASE_MS),
      attempts: { increment: 1 },
      // A reclaimed job starts over; the last run's percentage no longer holds.
      progress: null,
    },
  });
  if (count === 0) return undefined;
  return prisma.mediaJob.findFirst({
    where: { id: candidate.id, lease_id: lease },
    select: { id: true, media_id: true, kind: true, attempts: true, lease_id: true },
  }) as Promise<Claimed | null>;
}

async function run(job: Claimed, signal: AbortSignal): Promise<void> {
  const owned = { id: job.id, lease_id: job.lease_id };
  const media = await prisma.media.findUnique({
    where: { id: job.media_id },
    select: { id: true, user_id: true, file_data: true, mime_type: true },
  });
  // Aborts when the job is no longer ours: its file was deleted, or another worker took it over.
  const lost = new AbortController();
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
  const heartbeat = setInterval(() => {
    const data = {
      locked_until: new Date(Date.now() + LEASE_MS),
      ...(progress !== saved && { progress }),
    };
    saved = progress;
    void prisma.mediaJob
      .updateMany({ where: owned, data })
      .then(({ count }) => {
        if (count === 0) lost.abort();
      })
      .catch((error: unknown) => {
        logger.warn({ error, kind: job.kind }, 'Media job heartbeat failed');
      });
  }, HEARTBEAT_MS);
  heartbeat.unref?.();
  try {
    // A deleted file takes its jobs with it; this only covers the moment in between.
    if (media)
      await handlers[job.kind as MediaJobKind](media, {
        signal: AbortSignal.any([signal, lost.signal]),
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
        data: { lease_id: null, locked_until: null, progress: null, attempts: { decrement: 1 } },
      });
      return;
    }
    const final = job.attempts >= MAX_ATTEMPTS;
    const { count } = await prisma.mediaJob.updateMany({
      where: owned,
      data: {
        lease_id: null,
        locked_until: null,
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
    clearInterval(heartbeat);
  }
}

function idle(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      state.waiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, POLL_MS);
    timer.unref?.();
    state.waiters.add(done);
  });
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
    if (job === null) await idle();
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

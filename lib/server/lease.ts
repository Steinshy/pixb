import { randomUUID } from 'node:crypto';

// Background work kept in the database survives restarts: a worker leases a row and renews the
// lease while it works, so a lapsed lease means the worker is gone and another one may take over.
// Every write names the lease, so a worker that lost its row can no longer change it.

// Twelve missed heartbeats: long enough for a database hiccup, short enough to resume soon after a
// crash.
const LEASE_MS = 60_000;
const HEARTBEAT_MS = 5_000;
export const MAX_ATTEMPTS = 5;
/** 30 s, 1 min, 2 min, 4 min between attempts. */
export const retryDelay = (attempt: number) => Math.min(30_000 * 2 ** (attempt - 1), 60 * 60_000);

const lockedUntil = () => new Date(Date.now() + LEASE_MS);

/** Matches rows that are due and that no living worker holds. */
export const dueAndFree = (now: Date) => ({
  run_after: { lte: now },
  OR: [{ locked_until: null }, { locked_until: { lt: now } }],
});
/** Takes a row. Only a compare-and-set with `dueAndFree` makes sure one worker wins it. */
export const newLease = () => ({
  lease_id: randomUUID() as string,
  locked_until: lockedUntil(),
  attempts: { increment: 1 },
});
export const RELEASED = { lease_id: null, locked_until: null };

/**
 * Renews a lease until `stop`. `lost` aborts once the row is no longer ours: it was deleted, or
 * another worker took it over.
 */
export function keepLease(
  renew: (lease: { locked_until: Date }) => Promise<{ count: number }>,
  onError: (error: unknown) => void,
): { lost: AbortSignal; stop: () => void } {
  const lost = new AbortController();
  const heartbeat = setInterval(() => {
    void renew({ locked_until: lockedUntil() })
      .then(({ count }) => {
        if (count === 0) lost.abort();
      })
      .catch(onError);
  }, HEARTBEAT_MS);
  heartbeat.unref?.();
  return { lost: lost.signal, stop: () => clearInterval(heartbeat) };
}

/** Waits for the next poll, or for one of `waiters` to be called because there is new work. */
export function idle(waiters: Set<() => void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      waiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    waiters.add(done);
  });
}

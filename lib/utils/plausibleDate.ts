const EARLIEST = Date.UTC(1900, 0, 1);
const LATEST_AHEAD_MS = 24 * 60 * 60 * 1000;
// QuickTime's and Unix's zero dates mean "never set", not a real capture.
const UNSET_DATES = new Set([Date.UTC(1904, 0, 1), 0]);

/** A moment a photo can have been taken, from milliseconds since 1970; null for anything else. */
export function plausibleDate(time: number): Date | null {
  if (!Number.isFinite(time) || UNSET_DATES.has(time)) return null;
  if (time < EARLIEST || time > Date.now() + LATEST_AHEAD_MS) return null;
  return new Date(time);
}

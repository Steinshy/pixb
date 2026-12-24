// A library day is "2026-12-24", read in UTC like months (lib/utils/months.ts).
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Photography is younger than this. */
const FIRST_YEAR = 1800;

export function dayOf(isoDate: string): string {
  return isoDate.slice(0, 10);
}

/** Whether a file can have this date: a real day, not in the future wherever it is typed. */
export function isFileDay(day: string, now = Date.now()): boolean {
  const match = DAY.exec(day);
  if (!match || Number(match[1]) < FIRST_YEAR) return false;
  const time = Date.parse(`${day}T00:00:00Z`);
  // 31 February is either refused or moved to March, depending on the engine.
  if (Number.isNaN(time) || dayOf(new Date(time).toISOString()) !== day) return false;
  return time <= now + DAY_MS;
}

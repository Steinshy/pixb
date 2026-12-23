// A library month is "2026-12". Months are read in UTC everywhere: a photo without a time zone
// keeps the camera's own clock as if it were UTC, so it stays in the month it was taken.
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** The first moment of a month and of the one after it, or null for anything else. */
export function monthRange(month: string | null): { start: Date; end: Date } | null {
  const match = month && MONTH.exec(month);
  if (!match) return null;
  const [year, index] = [Number(match[1]), Number(match[2]) - 1];
  return { start: new Date(Date.UTC(year, index)), end: new Date(Date.UTC(year, index + 1)) };
}

/** "December 2026", or only "December", starting with a capital in every language. */
export function monthLabel(month: string, locale: string, withYear = true): string {
  const label = new Intl.DateTimeFormat(locale, {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

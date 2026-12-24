import { describe, expect, it } from 'vitest';
import { dayOf, isFileDay } from '@/lib/utils/days';

const now = Date.parse('2026-12-24T12:00:00Z');

describe('file days', () => {
  it.each(['2026-12-24', '2026-12-25', '1998-07-14', '2024-02-29', '1800-01-01'])(
    'accepts %s',
    (day) => expect(isFileDay(day, now)).toBe(true),
  );
  it.each(['2026-12-26', '2023-02-29', '2024-04-31', '2024-13-01', '2024-00-10', '1799-12-31'])(
    'refuses %s',
    (day) => expect(isFileDay(day, now)).toBe(false),
  );
  it.each(['', '98-07-14', '2024-7-4', '2024-07-04T00:00:00Z', 'ab-07-04'])(
    'refuses "%s", which is not a day',
    (day) => expect(isFileDay(day, now)).toBe(false),
  );
  it('takes the day of a date', () => {
    expect(dayOf('2026-01-02T23:59:59.000Z')).toBe('2026-01-02');
  });
});

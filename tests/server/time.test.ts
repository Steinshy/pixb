import { describe, expect, it } from 'vitest';

import { timeDistance } from '@/lib/server/time';

describe('time helpers', () => {
  it('formats time distance without in/ago', () => {
    const now = new Date('2025-01-01T00:00:00Z');
    const future = new Date('2025-01-01T00:01:00Z');
    const past = new Date('2024-12-31T23:59:00Z');

    expect(timeDistance(future, now)).toBe('1 minute');
    expect(timeDistance(past, now)).toBe('1 minute');
  });
});

it.each([
  ['2025-01-01T00:00:30Z', '30 seconds'],
  ['2025-01-01T05:00:00Z', '5 hours'],
  ['2025-01-11T00:00:00Z', '10 days'],
  ['2025-04-01T00:00:00Z', '3 months'],
  ['2027-01-01T00:00:00Z', '2 years'],
])('formats the distance to %s as %s', (date, expected) => {
  expect(timeDistance(new Date(date), new Date('2025-01-01T00:00:00Z'))).toBe(expected);
});

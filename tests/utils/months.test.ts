import { expect, it } from 'vitest';
import { monthLabel, monthOf, monthRange } from '@/lib/utils/months';

it('reads months in UTC, so every time zone agrees on them', () => {
  expect(monthOf('2026-12-31T23:59:59.999Z')).toBe('2026-12');
  expect(monthOf('2027-01-01T00:00:00.000Z')).toBe('2027-01');
  expect(monthLabel('2026-12', 'en')).toBe('December 2026');
});
it('starts with a capital in every language and can leave out the year', () => {
  expect(monthLabel('2026-08', 'fr')).toBe('Août 2026');
  expect(monthLabel('2026-08', 'fr', false)).toBe('Août');
});
it('covers a whole month, over a new year too', () => {
  expect(monthRange('2026-12')).toEqual({
    start: new Date('2026-12-01T00:00:00Z'),
    end: new Date('2027-01-01T00:00:00Z'),
  });
  expect(monthRange(null)).toBeNull();
  expect(monthRange('2026-00')).toBeNull();
});

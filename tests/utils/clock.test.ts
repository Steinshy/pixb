import { expect, it } from 'vitest';
import { formatClock } from '@/lib/utils/clock';

it.each([
  [0, '0:00'],
  [7.9, '0:07'],
  [59.999, '0:59'],
  [750, '12:30'],
  [3599, '59:59'],
  [3723, '1:02:03'],
  [36000, '10:00:00'],
  [-0.2, '0:00'],
])('shows %s seconds as %s', (seconds, shown) => {
  expect(formatClock(seconds)).toBe(shown);
});

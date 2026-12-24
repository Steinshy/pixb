import { expect, it } from 'vitest';
import { pageNumber } from '@/lib/server/pagy';

it.each([
  ['', 1],
  ['page=', 1],
  ['page=3', 3],
  ['page=0', 1],
  ['page=-2', 1],
  ['page=1.5', 1],
  ['page=abc', 1],
  ['page=Infinity', 1],
  ['page=99999999', 100000],
])('reads "%s" as page %i', (query, page) => {
  expect(pageNumber(new URLSearchParams(query))).toBe(page);
});

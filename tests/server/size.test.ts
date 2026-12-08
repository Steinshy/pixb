import { expect, it } from 'vitest';

import { formatBytes } from '@/lib/server/size';

it.each([
  [0, '0 B'],
  [512, '512 B'],
  [1536, '1.5 KB'],
  [20n * 1024n * 1024n, '20 MB'],
  [Number.NaN, '0 B'],
  [Number.POSITIVE_INFINITY, '0 B'],
])('formats %s bytes as %s', (bytes, expected) => {
  expect(formatBytes(bytes)).toBe(expected);
});

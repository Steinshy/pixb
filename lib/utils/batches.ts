import { FILE_IDS_PER_REQUEST } from '@/lib/config/library';

/** Splits a list into parts one request can take. */
export function requestBatches<T>(items: T[]): T[][] {
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += FILE_IDS_PER_REQUEST)
    batches.push(items.slice(start, start + FILE_IDS_PER_REQUEST));
  return batches;
}

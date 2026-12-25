import { useShelfUploads } from '../ShelfUploads';

/** The bytes this person can still add; null without a limit. */
export function useFreeSpace(): number | null {
  const { quota } = useShelfUploads();
  if (!quota || quota.unlimited || quota.total === null) return null;
  return Math.max(0, quota.total - quota.used);
}

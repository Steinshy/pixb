import { useMemo, useState } from 'react';
import { chosenItems, type DriveChoice } from '@/lib/import/takeout/driveChoice';
import type { TakeoutPlan } from '@/lib/import/takeout/read';

const keyOf = (userId: string) => `pixb-import-drive-${userId}`;

function read(userId: string): DriveChoice | null {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(userId)) ?? 'null') as DriveChoice | null;
    return saved && { media: saved.media === true, other: saved.other === true };
  } catch {
    return null;
  }
}
function save(userId: string, choice: DriveChoice | null) {
  try {
    if (choice) localStorage.setItem(keyOf(userId), JSON.stringify(choice));
    else localStorage.removeItem(keyOf(userId));
  } catch {
    // Storage can be blocked: carrying on after a stop then starts from the usual choice.
  }
}

/**
 * Which files of Drive to add: none beside Google Photos, and all of them when there is nothing
 * else. An import that was stopped finds its choice again, or half of Drive could be forgotten.
 */
export function useDriveChoice(plan: TakeoutPlan, userId: string | undefined) {
  const { items: photos, drive } = plan;
  const remembered = useMemo(() => (userId ? read(userId) : null), [userId]);
  const [picked, setPicked] = useState<DriveChoice | null>(null);
  const alone = !photos.length;
  /** Files of one kind and nothing else: there is nothing to choose. */
  const fixed = alone && !(drive.media.length && drive.other.length);
  const usual = { media: alone, other: alone };
  const { media, other } = fixed ? usual : (picked ?? remembered ?? usual);
  const items = useMemo(() => chosenItems(plan, { media, other }), [plan, media, other]);
  const choice: DriveChoice = { media, other };
  return {
    fixed,
    choice,
    items,
    choose: (change: Partial<DriveChoice>) => setPicked({ ...choice, ...change }),
    /** Keeps the choice until the import has gone through every file; returns what forgets it. */
    remember: (id: string) => {
      if (!drive.media.length && !drive.other.length) return undefined;
      // The usual choice comes back by itself, and must not follow someone to another export.
      save(id, media === alone && other === alone ? null : choice);
      return () => save(id, null);
    },
  };
}

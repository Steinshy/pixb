import type { ImportItem } from '../types';
import type { TakeoutPlan } from './read';

/** Which files of Google Drive to add. */
export type DriveChoice = { media: boolean; other: boolean };

/** The collection for all of them, in every language: it is a brand. */
export const DRIVE_COLLECTION = 'Google Drive';

// From the start of the path: an album of Google Photos can be called "Drive" too.
export const isInDrive = (path: string) => path.startsWith('Takeout/Drive/');

const collected = (item: ImportItem): ImportItem => ({
  ...item,
  albums: [...item.albums, DRIVE_COLLECTION],
});

/** What to import, in order: Google Photos first, so that Drive waits when there is no room left. */
export function chosenItems(
  { items, drive }: Pick<TakeoutPlan, 'items' | 'drive'>,
  { media, other }: DriveChoice,
): ImportItem[] {
  return [
    ...(media ? items.map((item) => (item.inDrive ? collected(item) : item)) : items),
    ...(media ? drive.media.map(collected) : []),
    ...(other ? drive.other.map(collected) : []),
  ];
}

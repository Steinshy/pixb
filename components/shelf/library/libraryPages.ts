import type { LibraryMonth, LibraryPage } from '@/types/library';
import { shelfApi } from '../api';
import type { Destination } from './useLibraryFeed';

const PAGES_AT_ONCE = 6;

/** Adds files that are not listed yet: a page can repeat some when files were added meanwhile. */
export function appendFiles(files: LibraryPage['files'], next: LibraryPage['files']) {
  const known = new Set(files.map((file) => file.id));
  return [...files, ...next.filter((file) => !known.has(file.id))];
}

/** Adds the months of another page; the later answer knows a month they share best. */
export function appendMonths(months: LibraryMonth[] = [], next?: LibraryMonth[]) {
  return next && [...months.filter(({ month }) => !next.some((n) => n.month === month)), ...next];
}

/** Moves files within the list, in the order given; null when one of them isn't in it. */
export function placeFiles(files: LibraryPage['files'], ids: string[], to: Destination) {
  const byId = new Map(files.map((file) => [file.id, file]));
  const moved = ids.flatMap((id) => byId.get(id) ?? []);
  const chosen = new Set(ids);
  const rest = files.filter((file) => !chosen.has(file.id));
  const at =
    to === 'start'
      ? 0
      : to === 'end'
        ? rest.length
        : rest.findIndex((file) => file.id === to.before);
  if (moved.length !== ids.length || at < 0) return null;
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

/**
 * Where files dropped beside another one go, or null when that changes nothing. The end is only
 * known once every file is loaded.
 */
export function dropPlace(
  files: LibraryPage['files'],
  ids: string[],
  beside: string,
  after: boolean,
  more: boolean,
): Destination | null {
  const from = files.findIndex((file) => file.id === beside) + (after ? 1 : 0);
  // Beside a file that moves along, the next one that stays marks the same place.
  const next = files.slice(from).find((file) => !ids.includes(file.id));
  if (!next && more) return null;
  const to: Destination = next ? { before: next.id } : 'end';
  const placed = placeFiles(files, ids, to);
  return placed?.some((file, index) => file !== files[index]) ? to : null;
}

/** Loads the first `count` pages as one, so refreshing a long list keeps its length and place. */
export async function loadPages(
  address: (page: number) => string,
  count: number,
): Promise<LibraryPage> {
  let result = await shelfApi<LibraryPage>(address(1));
  for (let page = 2; page <= count && result.hasMore; page += PAGES_AT_ONCE) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(PAGES_AT_ONCE, count - page + 1) }, (_, index) =>
        shelfApi<LibraryPage>(address(page + index)),
      ),
    );
    for (const next of batch) {
      if (!result.hasMore) break;
      result = {
        ...next,
        files: appendFiles(result.files, next.files),
        months: appendMonths(result.months, next.months),
      };
    }
  }
  return result;
}

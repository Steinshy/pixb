import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { InitialLibraryData, LibraryFile, LibraryOrder, LibraryPage } from '@/types/library';
import { readOrder, saveOrder } from '@/lib/utils/libraryOrder';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import { appendFiles, appendMonths, loadPages, placeFiles } from './libraryPages';
import type { ErrorText } from './useErrorText';

type Uploads = ReturnType<typeof useShelfUploads>;
/** Where files go in a collection's own order. */
export type Destination = { before: string } | 'start' | 'end';

// The loaded page of files with its filters, selection and open viewer.
export function useLibraryFeed({
  favorites,
  deleted = false,
  collectionId,
  initialData,
  hydrated,
  uploads,
  errorText,
}: {
  favorites: boolean;
  /** Recently deleted files instead of the library. */
  deleted?: boolean;
  collectionId?: string;
  initialData?: InitialLibraryData;
  hydrated: boolean;
  uploads: Uploads;
  errorText: ErrorText;
}) {
  // The library and the favorites open in the order chosen last; the other lists start afresh.
  const remembers = !deleted && !collectionId;
  const [files, setFiles] = useState<LibraryFile[]>(initialData?.page.files ?? []),
    [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [sharedOnly, setSharedOnly] = useState(false),
    // Null until someone chooses: a collection then opens in its own order, the rest newest first.
    // The server already read a remembered choice; a page opened later may be older than the last.
    [chosenOrder, setChosenOrder] = useState<LibraryOrder | null>(() =>
      hydrated ? (initialData?.order ?? null) : remembers ? readOrder(favorites) : null,
    ),
    [arranged, setArranged] = useState(initialData?.page.arranged ?? false),
    // They belong to the files on screen, so both change together.
    [months, setMonths] = useState(initialData?.page.months),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(initialData?.page.total ?? 0),
    [more, setMore] = useState(initialData?.page.hasMore ?? false),
    [loading, setLoading] = useState(!initialData),
    [error, setError] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [start, setStart] = useState<{ filters: string; month: string } | null>(null),
    [viewed, setViewed] = useState<LibraryFile | null>(null);
  const order: LibraryOrder = chosenOrder ?? (arranged ? 'custom' : 'newest');
  const requestedOrder = chosenOrder ?? (collectionId ? null : 'newest');
  const filters = new URLSearchParams({
    q: search,
    type,
    ...(requestedOrder ? { order: requestedOrder } : {}),
    ...(favorites ? { favorite: 'true' } : {}),
    ...(deleted ? { deleted: 'true' } : {}),
    ...(sharedOnly ? { shared: 'true' } : {}),
    ...(collectionId ? { collection: collectionId } : {}),
  }).toString();
  // A chosen month belongs to the filters it was chosen under: other results may not have it.
  const month = start?.filters === filters ? start.month : null;
  const address = useCallback(
    (nextPage: number) =>
      `/api/v1/medias?${filters}${month ? `&from=${month}` : ''}${nextPage > 1 ? `&page=${nextPage}` : ''}`,
    [filters, month],
  );
  // For what goes on after a request: more files may have been loaded than when it started.
  const latest = useRef({ files, more, order });
  useLayoutEffect(() => {
    latest.current = { files, more, order };
  });
  const request = useRef(0);
  const fetching = useRef(false);
  // How far the list was loaded, and for which results.
  const loaded = useRef({ address: address(1), pages: 1 });
  // Which results the files on screen are: the old ones until the first answer for new filters.
  const shown = useRef(address(1));
  const initialRequest = useRef(Boolean(initialData) && hydrated);
  const initialRevalidation = useRef(Boolean(initialData) && !hydrated);
  const initialContext = useRef({ favorites, collectionId, order: initialData?.order ?? null });
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 220);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const reordered = chosenOrder !== initialContext.current.order;
    if (
      initialRequest.current &&
      !search &&
      type === 'all' &&
      !reordered &&
      !sharedOnly &&
      !month &&
      uploads.revision === 0 &&
      favorites === initialContext.current.favorites &&
      collectionId === initialContext.current.collectionId
    )
      return () => {
        request.current++;
      };
    initialRequest.current = false;
    const version = ++request.current;
    fetching.current = true;
    // A refresh of what is on screen happens behind it: nothing is taken away meanwhile.
    const refreshing = shown.current === address(1) && latest.current.files.length > 0;
    if (
      !initialRevalidation.current ||
      search ||
      type !== 'all' ||
      reordered ||
      sharedOnly ||
      month
    )
      setLoading((current) => current || !refreshing);
    setError('');
    // A refresh of the same results, after every upload for one, keeps its length and what is
    // selected; other results start from their first page with nothing selected.
    if (loaded.current.address !== address(1)) {
      loaded.current = { address: address(1), pages: 1 };
      setSelected([]);
    }
    loadPages(address, loaded.current.pages)
      .then((r) => {
        if (version === request.current) {
          shown.current = address(1);
          setFiles(r.files);
          setMonths(r.months);
          setSelected((current) => current.filter((id) => r.files.some((file) => file.id === id)));
          setPage(r.page);
          setViewed((current) =>
            current ? (r.files.find((file) => file.id === current.id) ?? null) : null,
          );
          setTotal(r.total);
          setMore(r.hasMore);
          setArranged(Boolean(r.arranged));
        }
      })
      .catch((e) => {
        if (version === request.current) {
          setError(errorText(e, 'loadFailed'));
          if (refreshing) return;
          setFiles([]);
          setSelected([]);
          setViewed(null);
          setMore(false);
        }
      })
      .finally(() => {
        if (version === request.current) {
          initialRevalidation.current = false;
          fetching.current = false;
          setLoading(false);
        }
      });
    return () => {
      request.current++;
    };
  }, [
    address,
    search,
    type,
    chosenOrder,
    month,
    favorites,
    sharedOnly,
    collectionId,
    uploads.revision,
    errorText,
  ]);
  const busy = selected.length > 0 || viewed !== null;
  const { importRun } = uploads;
  useEffect(() => (busy ? importRun.holdRefresh() : undefined), [busy, importRun]);
  const scrolled = page > 1;
  useEffect(
    () => (scrolled ? importRun.holdRefresh('scrolled') : undefined),
    [scrolled, importRun],
  );
  async function loadMore() {
    setError('');
    setLoading(true);
    const version = request.current;
    // A refresh that takes over meanwhile loads this page too.
    loaded.current.pages = page + 1;
    try {
      const r = await shelfApi<LibraryPage>(address(page + 1));
      if (version === request.current) {
        setFiles((prev) => appendFiles(prev, r.files));
        setMonths((prev) => appendMonths(prev, r.months));
        setPage(r.page);
        setMore(r.hasMore);
      }
    } catch (e) {
      if (version === request.current) {
        loaded.current.pages = page;
        setError(errorText(e, 'loadFailed'));
      }
    } finally {
      if (version === request.current) setLoading(false);
    }
  }
  function matchesResult(candidate: LibraryFile) {
    return (
      (!favorites || candidate.favorite) &&
      (!sharedOnly || candidate.shared) &&
      // A document found by its text stays, whatever it is called.
      (Boolean(candidate.textMatch) ||
        candidate.name.toLowerCase().includes(search.trim().slice(0, 255).toLowerCase()))
    );
  }
  function replace(changed: LibraryFile) {
    // Only a search knows where the text matched; an edit doesn't change that.
    const textMatch = files.find((f) => f.id === changed.id)?.textMatch;
    const file = textMatch ? { ...changed, textMatch } : changed;
    const excluded = !matchesResult(file);
    if (excluded && files.some((f) => f.id === file.id)) setTotal((v) => Math.max(0, v - 1));
    setFiles((prev) => prev.map((f) => (f.id === file.id ? file : f)).filter(matchesResult));
    if (excluded) setSelected((prev) => prev.filter((id) => id !== file.id));
    setViewed((prev) => (prev?.id === file.id ? (excluded ? null : file) : prev));
  }
  /** The same change for several files, already saved. */
  function change(ids: string[], changes: Pick<LibraryFile, 'favorite'>) {
    const changed = new Set(ids);
    const apply = (file: LibraryFile) => (changed.has(file.id) ? { ...file, ...changes } : file);
    setFiles((prev) => prev.map(apply).filter((file) => !favorites || file.favorite));
    setViewed((prev) => prev && apply(prev));
    if (favorites && !changes.favorite)
      setSelected((prev) => prev.filter((id) => !changed.has(id)));
  }
  /** Shows files in the place they were moved to; false when only a refresh can. */
  function place(ids: string[], to: Destination) {
    const now = latest.current;
    if (fetching.current || now.order !== 'custom' || (to === 'end' && now.more)) return false;
    const placed = placeFiles(now.files, ids, to);
    if (placed) {
      setFiles(placed);
      setArranged(true);
    }
    return Boolean(placed);
  }
  function setOrder(next: LibraryOrder | null) {
    setChosenOrder(next);
    if (remembers && next) saveOrder(favorites, next);
  }
  function clearFilters() {
    setQuery('');
    setSearch('');
    setType('all');
    setSharedOnly(false);
    setStart(null);
  }
  return {
    files,
    months,
    setFiles,
    query,
    setQuery,
    search,
    setSearch,
    type,
    setType,
    sharedOnly,
    setSharedOnly,
    order,
    setOrder,
    arranged,
    place,
    clearFilters,
    filters,
    month,
    setMonth: (next: string | null) => setStart(next ? { filters, month: next } : null),
    total,
    more,
    loading,
    error,
    selected,
    setSelected,
    viewed,
    setViewed,
    loadMore,
    matchesResult,
    replace,
    change,
  };
}

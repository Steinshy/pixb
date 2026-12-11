import { useEffect, useRef, useState } from 'react';
import type { InitialLibraryData, LibraryFile, LibraryPage } from '@/types/library';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import type { ErrorText } from './useErrorText';

type Uploads = ReturnType<typeof useShelfUploads>;

// The loaded page of files with its filters, selection and open viewer.
export function useLibraryFeed({
  favorites,
  collectionId,
  initialData,
  hydrated,
  uploads,
  errorText,
}: {
  favorites: boolean;
  collectionId?: string;
  initialData?: InitialLibraryData;
  hydrated: boolean;
  uploads: Uploads;
  errorText: ErrorText;
}) {
  const [files, setFiles] = useState<LibraryFile[]>(initialData?.page.files ?? []),
    [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [sharedOnly, setSharedOnly] = useState(false),
    [order, setOrder] = useState<'newest' | 'oldest'>('newest'),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(initialData?.page.total ?? 0),
    [more, setMore] = useState(initialData?.page.hasMore ?? false),
    [loading, setLoading] = useState(!initialData),
    [error, setError] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [viewed, setViewed] = useState<LibraryFile | null>(null);
  const request = useRef(0);
  const initialRequest = useRef(Boolean(initialData) && hydrated);
  const initialRevalidation = useRef(Boolean(initialData) && !hydrated);
  const initialContext = useRef({ favorites, collectionId });
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 220);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (
      initialRequest.current &&
      !search &&
      type === 'all' &&
      order === 'newest' &&
      !sharedOnly &&
      uploads.revision === 0 &&
      favorites === initialContext.current.favorites &&
      collectionId === initialContext.current.collectionId
    )
      return () => {
        request.current++;
      };
    initialRequest.current = false;
    const version = ++request.current;
    if (
      !initialRevalidation.current ||
      search ||
      type !== 'all' ||
      order !== 'newest' ||
      sharedOnly
    )
      setLoading(true);
    setError('');
    setSelected([]);
    setPage(1);
    const params = new URLSearchParams({
      q: search,
      type,
      order,
      ...(favorites ? { favorite: 'true' } : {}),
      ...(sharedOnly ? { shared: 'true' } : {}),
      ...(collectionId ? { collection: collectionId } : {}),
    });
    shelfApi<LibraryPage>(`/api/v1/medias?${params}`)
      .then((r) => {
        if (version === request.current) {
          setFiles(r.files);
          setViewed((current) =>
            current ? (r.files.find((file) => file.id === current.id) ?? null) : null,
          );
          setTotal(r.total);
          setMore(r.hasMore);
        }
      })
      .catch((e) => {
        if (version === request.current) {
          setError(errorText(e));
          setFiles([]);
          setViewed(null);
          setMore(false);
        }
      })
      .finally(() => {
        if (version === request.current) {
          initialRevalidation.current = false;
          setLoading(false);
        }
      });
    return () => {
      request.current++;
    };
  }, [search, type, order, favorites, sharedOnly, collectionId, uploads.revision, errorText]);
  async function loadMore() {
    setError('');
    setLoading(true);
    const version = request.current;
    const params = new URLSearchParams({
      q: search,
      type,
      order,
      page: String(page + 1),
      ...(favorites ? { favorite: 'true' } : {}),
      ...(sharedOnly ? { shared: 'true' } : {}),
      ...(collectionId ? { collection: collectionId } : {}),
    });
    try {
      const r = await shelfApi<LibraryPage>(`/api/v1/medias?${params}`);
      if (version === request.current) {
        setFiles((prev) => [...prev, ...r.files.filter((f) => !prev.some((p) => p.id === f.id))]);
        setPage(r.page);
        setMore(r.hasMore);
      }
    } catch (e) {
      if (version === request.current) setError(errorText(e));
    } finally {
      if (version === request.current) setLoading(false);
    }
  }
  function matchesResult(candidate: LibraryFile) {
    return (
      (!favorites || candidate.favorite) &&
      (!sharedOnly || candidate.shared) &&
      candidate.name.toLowerCase().includes(search.trim().slice(0, 255).toLowerCase())
    );
  }
  function replace(file: LibraryFile) {
    const excluded = !matchesResult(file);
    if (excluded && files.some((f) => f.id === file.id)) setTotal((v) => Math.max(0, v - 1));
    setFiles((prev) => prev.map((f) => (f.id === file.id ? file : f)).filter(matchesResult));
    if (excluded) setSelected((prev) => prev.filter((id) => id !== file.id));
    setViewed((prev) => (prev?.id === file.id ? (excluded ? null : file) : prev));
  }
  return {
    files,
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
  };
}

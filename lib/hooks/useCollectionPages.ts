'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { shelfApi } from '@/components/shelf/api';
import { useServerHydration } from '@/lib/hooks/useServerHydration';
import type { CollectionPage, LibraryCollection } from '@/types/library';

export type CollectionOrder = 'newest' | 'oldest';

// Pages the collection list from the server (search, order, Load more) so no screen ever holds
// every collection. A newer search always wins: late responses from older ones are ignored.
export function useCollectionPages({
  query,
  order = 'newest',
  revision = 0,
  initial,
}: {
  query: string;
  order?: CollectionOrder;
  revision?: number;
  initial?: CollectionPage;
}) {
  const serverHydration = useServerHydration();
  const skipFirst = useRef(initial !== undefined && serverHydration);
  const quietFirst = useRef(initial !== undefined && !serverHydration);
  const request = useRef(0);
  // Once rows are on screen, a new search or sort keeps them visible until the answer arrives.
  const loaded = useRef(initial !== undefined);
  const [search, setSearch] = useState(query);
  const [retries, setRetries] = useState(0);
  const [collections, setCollections] = useState<LibraryCollection[]>(initial?.collections ?? []);
  const [total, setTotal] = useState(initial?.total ?? 0);
  const [deletedFiles, setDeletedFiles] = useState(initial?.deletedFiles ?? 0);
  const [page, setPage] = useState(initial?.page ?? 1);
  const [hasMore, setHasMore] = useState(initial?.hasMore ?? false);
  const [loading, setLoading] = useState(initial === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const trimmed = search.trim();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 220);
    return () => clearTimeout(timer);
  }, [query]);

  const url = useCallback(
    (nextPage: number) =>
      `/api/v1/collections?${new URLSearchParams({
        ...(trimmed ? { q: trimmed } : {}),
        order,
        page: String(nextPage),
      })}`,
    [order, trimmed],
  );

  useEffect(() => {
    if (skipFirst.current && !trimmed && order === 'newest' && revision === 0 && !retries)
      return () => {
        request.current++;
      };
    skipFirst.current = false;
    const version = ++request.current;
    if (!loaded.current) setLoading(true);
    else if (!quietFirst.current || trimmed || order !== 'newest') setRefreshing(true);
    // A Load more still in flight belongs to the previous search and must not keep its spinner.
    setLoadingMore(false);
    setFailed(false);
    shelfApi<CollectionPage>(url(1))
      .then((result) => {
        if (version !== request.current) return;
        loaded.current = true;
        setCollections(result.collections);
        setTotal(result.total);
        setDeletedFiles(result.deletedFiles);
        setPage(result.page);
        setHasMore(result.hasMore);
      })
      .catch(() => {
        if (version !== request.current) return;
        loaded.current = false;
        setCollections([]);
        setHasMore(false);
        setFailed(true);
      })
      .finally(() => {
        if (version !== request.current) return;
        quietFirst.current = false;
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      request.current++;
    };
  }, [order, retries, revision, trimmed, url]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    const version = request.current;
    setLoadingMore(true);
    setFailed(false);
    try {
      const result = await shelfApi<CollectionPage>(url(page + 1));
      if (version !== request.current) return;
      setCollections((current) => [
        ...current,
        ...result.collections.filter((item) => !current.some((known) => known.id === item.id)),
      ]);
      setTotal(result.total);
      setPage(result.page);
      setHasMore(result.hasMore);
    } catch {
      if (version === request.current) setFailed(true);
    } finally {
      if (version === request.current) setLoadingMore(false);
    }
  }

  return {
    collections,
    total,
    deletedFiles,
    hasMore,
    loading,
    refreshing,
    loadingMore,
    failed,
    // True only when the owner has no collections at all, never for a failed load or a search.
    empty: !loading && !failed && !trimmed && total === 0,
    searching: Boolean(trimmed),
    loadMore,
    retry: () => (collections.length ? void loadMore() : setRetries((count) => count + 1)),
  };
}

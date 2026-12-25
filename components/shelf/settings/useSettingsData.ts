'use client';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { shelfApi } from '../api';
import type {
  InstanceData,
  InstanceResponse,
  Item,
  KeyAttributes,
  Mail,
  Section,
  SessionAttributes,
  UserAttributes,
} from './types';

const isStatic = (value: Section) =>
  value === 'account' || value === 'security' || value === 'import';

async function fetchPage<A>(path: string, key: string, page: number) {
  const r = await shelfApi<Record<string, unknown>>(`/api/v1/${path}?page=${page}`);
  return {
    items: (r[key] as { data: Item<A>[] }).data,
    pages: (r.pagy as { pages: number }).pages,
  };
}

// Owns the active section, its page and the data it loads.
export function useSettingsData(initialTab: string | undefined, sections: readonly Section[]) {
  const t = useTranslations('shelf');
  const [requestedTab, setRequestedTab] = useState(initialTab);
  const section = sections.find((item) => item === requestedTab) ?? 'account';
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(!isStatic(section)),
    [loadFailed, setLoadFailed] = useState(false),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [version, setVersion] = useState(0),
    [keys, setKeys] = useState<Item<KeyAttributes>[]>([]),
    [sessions, setSessions] = useState<Item<SessionAttributes>[]>([]),
    [users, setUsers] = useState<Item<UserAttributes>[]>([]),
    [instance, setInstance] = useState<InstanceData | null>(null);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let live = true;
    setError('');
    setLoadFailed(false);
    setPages(1);
    if (isStatic(section)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const loadPaged = async <A>(path: string, key: string, set: (items: Item<A>[]) => void) => {
      const result = await fetchPage<A>(path, key, page);
      if (!live) return;
      set(result.items);
      setPages(result.pages);
      setPage((current) => Math.min(current, result.pages));
    };
    const load = async () => {
      if (section === 'api') await loadPaged('api_keys', 'apiKeys', setKeys);
      if (section === 'sessions') await loadPaged('sessions', 'sessions', setSessions);
      if (section === 'users') await loadPaged('users', 'users', setUsers);
      if (section === 'instance') {
        const [r, mail] = await Promise.all([
          shelfApi<InstanceResponse>('/api/v1/instance'),
          shelfApi<Mail>('/api/v1/settings/smtp'),
        ]);
        if (live) setInstance({ settings: r.settings, mail });
      }
    };
    load()
      .catch(() => {
        if (live) {
          setError(t('requestFailed'));
          setLoadFailed(true);
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [section, page, version, t]);
  const selectSection = useCallback(
    (value: Section) => {
      if (value === section) return;
      setRequestedTab(value);
      setPage(1);
      setError('');
      setLoadFailed(false);
      setLoading(!isStatic(value));
    },
    [section],
  );
  // A link to a section while Settings is already open.
  const linkedTab = useSearchParams()?.get('tab');
  useEffect(() => {
    if (!linkedTab) return;
    setRequestedTab(linkedTab);
    setPage(1);
  }, [linkedTab]);
  useEffect(() => {
    const restoreSection = () => {
      const tab = new URLSearchParams(window.location.search).get('tab');
      selectSection(sections.find((item) => item === tab) ?? 'account');
    };
    window.addEventListener('popstate', restoreSection);
    return () => window.removeEventListener('popstate', restoreSection);
  }, [sections, selectSection]);
  const changeSection = (value: string) => {
    const next = sections.find((item) => item === value);
    if (!next || next === section) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.pushState(null, '', url.href);
    selectSection(next);
  };
  return {
    section,
    changeSection,
    error,
    setError,
    loading,
    loadFailed,
    page,
    setPage,
    pages,
    reload,
    keys,
    sessions,
    users,
    instance,
  };
}

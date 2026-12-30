import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImportsResponse, ServerImport } from '@/types/import';
import { shelfApi } from '../api';
import { useShelfUploads } from '../ShelfUploads';

const URL = '/api/v1/imports';
const EVERY_MS = 3_000;

/** The import the server carries out for this person, followed while this page is on screen. */
export function useServerImport() {
  const { refresh } = useShelfUploads();
  const [data, setData] = useState<ImportsResponse | null>(null);
  const [failed, setFailed] = useState(false);
  /** Only the latest answer counts: one sent before the import was stopped would bring it back. */
  const latest = useRef(0);
  const added = useRef(0);
  const ask = useCallback(
    async (method: 'GET' | 'DELETE'): Promise<void> => {
      const request = ++latest.current;
      const answer = await shelfApi<ImportsResponse>(URL, { method, cache: 'no-store' });
      if (request !== latest.current) return;
      setData(answer);
      // The library and the room left follow what came in.
      const count = answer.import?.counts.added ?? 0;
      if (count > added.current) refresh();
      added.current = count;
    },
    [refresh],
  );
  const load = useCallback(() => {
    setFailed(false);
    ask('GET').catch(() => setFailed(true));
  }, [ask]);
  useEffect(() => {
    load();
    return () => {
      latest.current++;
    };
  }, [load]);

  const running = data?.import?.state === 'running';
  useEffect(() => {
    if (!running) return;
    // A lost answer changes nothing: the next one tells how far it is.
    const follow = () => {
      if (document.visibilityState === 'visible') ask('GET').catch(() => {});
    };
    const timer = setInterval(follow, EVERY_MS);
    document.addEventListener('visibilitychange', follow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', follow);
    };
  }, [running, ask]);

  return {
    immichUrl: data?.immichUrl ?? '',
    current: data?.import ?? null,
    loading: !data && !failed,
    failed: !data && failed,
    load,
    started: (current: ServerImport) => {
      latest.current++;
      added.current = 0;
      setData((previous) => previous && { ...previous, import: current });
    },
    /** Stops a running import, or puts the result of a finished one away. */
    end: () => ask('DELETE'),
  };
}

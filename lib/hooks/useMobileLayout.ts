'use client';

import { useCallback, useSyncExternalStore } from 'react';

const SIDEWAYS = '(max-height: 500px) and (max-width: 1000px)';
const MOBILE = `(max-width: 700px), ${SIDEWAYS}`;

function useMedia(query: string) {
  const subscribe = useCallback(
    (update: () => void) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener('change', update);
      return () => media?.removeEventListener('change', update);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

export const useMobileLayout = () => useMedia(MOBILE);
/** A phone held sideways: wide, with little height. */
export const useSidewaysLayout = () => useMedia(SIDEWAYS);

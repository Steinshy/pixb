import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { ShelfApiError } from '../api';

export function useErrorText() {
  const t = useTranslations('shelf');
  return useCallback(
    (e: unknown, fallback = 'requestFailed') =>
      t(
        e instanceof ShelfApiError && e.code !== 'requestFailed' && t.has(e.code)
          ? e.code
          : fallback,
      ),
    [t],
  );
}

export type ErrorText = ReturnType<typeof useErrorText>;

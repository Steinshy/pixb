import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { ShelfApiError } from '../api';

export function useErrorText() {
  const t = useTranslations('shelf');
  return useCallback(
    (e: unknown) => t(e instanceof ShelfApiError && t.has(e.code) ? e.code : 'requestFailed'),
    [t],
  );
}

export type ErrorText = ReturnType<typeof useErrorText>;

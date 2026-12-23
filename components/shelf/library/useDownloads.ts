import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { LibraryCollection } from '@/types/library';
import { shelfApi } from '../api';
import { startDownload } from '../download';
import type { useShelfUploads } from '../ShelfUploads';
import type { ErrorText } from './useErrorText';

// Downloads the selected files, or everything in the open collection.
export function useDownloads({
  activeCollection,
  uploads,
  errorText,
}: {
  activeCollection?: LibraryCollection;
  uploads: ReturnType<typeof useShelfUploads>;
  errorText: ErrorText;
}) {
  const t = useTranslations('shelf');
  const [preparing, setPreparing] = useState<'selection' | 'collection' | null>(null);
  const running = useRef(false);
  async function run(kind: 'selection' | 'collection', address: () => Promise<string>) {
    if (running.current) return;
    running.current = true;
    setPreparing(kind);
    try {
      const missing = await startDownload(await address());
      if (missing) uploads.notify(t('downloadMissing', { count: missing }), 'warning');
    } catch (error) {
      uploads.notify(errorText(error), 'danger');
    } finally {
      running.current = false;
      setPreparing(null);
    }
  }
  return {
    preparing,
    downloadSelection: (ids: string[]) =>
      run('selection', async () => {
        const name = activeCollection?.name ?? t('downloadName');
        const { url } = await shelfApi<{ url: string }>('/api/v1/medias/download', {
          method: 'POST',
          body: JSON.stringify({ ids, name }),
        });
        return url;
      }),
    downloadCollection: (id: string) =>
      run('collection', async () => `/api/v1/collections/${id}/download`),
  };
}

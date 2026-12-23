import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FILE_IDS_PER_REQUEST } from '@/lib/config/library';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import type { ErrorText } from './useErrorText';

export type DeletedFilesChange = 'restore' | 'deleteNow';

// Restores deleted files, or removes them for good. Used by Undo and by Recently deleted.
export function useDeletedFiles({
  uploads,
  errorText,
}: {
  uploads: ReturnType<typeof useShelfUploads>;
  errorText: ErrorText;
}) {
  const t = useTranslations('shelf');
  const running = useRef(false);
  const [pending, setPending] = useState<DeletedFilesChange | null>(null);
  /** Returns the files left to do: none after success, the rest when a request failed. */
  async function change(kind: DeletedFilesChange, ids: string[]): Promise<string[]> {
    if (running.current) return ids;
    running.current = true;
    setPending(kind);
    let left = ids;
    let count = 0;
    try {
      while (left.length) {
        const batch = left.slice(0, FILE_IDS_PER_REQUEST);
        const done = await shelfApi<{ count: number }>('/api/v1/medias/deleted', {
          method: kind === 'restore' ? 'POST' : 'DELETE',
          body: JSON.stringify({ ids: batch }),
        });
        count += done.count;
        left = left.slice(batch.length);
      }
      uploads.notify(t(kind === 'restore' ? 'restored' : 'deletedForGood', { count }));
    } catch (error) {
      uploads.notify(errorText(error), 'danger');
    } finally {
      running.current = false;
      setPending(null);
    }
    if (!left.length) uploads.refresh();
    return left;
  }
  return { pending, change };
}

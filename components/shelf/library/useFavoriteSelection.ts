import { useRef, useState } from 'react';
import { requestBatches } from '@/lib/utils/batches';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import type { ErrorText } from './useErrorText';
import type { useLibraryFeed } from './useLibraryFeed';

/** Adds the selected files to favorites, or takes them out once all of them are in. */
export function useFavoriteSelection({
  favorites,
  feed,
  uploads,
  errorText,
}: {
  favorites: boolean;
  feed: ReturnType<typeof useLibraryFeed>;
  uploads: ReturnType<typeof useShelfUploads>;
  errorText: ErrorText;
}) {
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const chosen = new Set(feed.selected);
  const all = chosen.size > 0 && feed.files.every((file) => !chosen.has(file.id) || file.favorite);
  async function toggle() {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    const favorite = !all;
    const done = new Set<string>();
    try {
      for (const ids of requestBatches(feed.selected)) {
        await shelfApi('/api/v1/medias', {
          method: 'PATCH',
          body: JSON.stringify({ ids, favorite }),
        });
        ids.forEach((id) => done.add(id));
        feed.change(ids, { favorite });
      }
    } catch (error) {
      // What is left stays selected, so trying again finishes the job.
      feed.setSelected((current) => current.filter((id) => !done.has(id)));
      uploads.notify(errorText(error), 'danger');
    } finally {
      if (favorites && !favorite && done.size) uploads.refresh();
      running.current = false;
      setSaving(false);
    }
  }
  return { all, saving, toggle };
}

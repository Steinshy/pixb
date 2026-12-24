import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { requestBatches } from '@/lib/utils/batches';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import type { ErrorText } from './useErrorText';
import type { Destination, useLibraryFeed } from './useLibraryFeed';

/** Arranges a collection: moves files to another place in it, or goes back to date order. */
export function useArrange({
  collectionId,
  feed,
  uploads,
  errorText,
}: {
  collectionId?: string;
  feed: ReturnType<typeof useLibraryFeed>;
  uploads: ReturnType<typeof useShelfUploads>;
  errorText: ErrorText;
}) {
  const t = useTranslations('shelf');
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  // The files waiting for their new place. Kept apart from the selection, which only holds files
  // on screen: these stay through a cleared search.
  const [moving, setMoving] = useState<string[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const address = `/api/v1/collections/${collectionId}/order`;

  async function run(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    try {
      await work();
    } catch (error) {
      uploads.notify(errorText(error), 'danger');
    } finally {
      running.current = false;
      setSaving(false);
    }
  }
  function start() {
    const chosen = new Set(feed.selected);
    setMoving(feed.files.filter((file) => chosen.has(file.id)).map((file) => file.id));
    feed.setSelected([]);
    feed.setViewed(null);
    feed.clearFilters();
    if (feed.order !== 'custom') feed.setOrder('custom');
  }
  function cancel() {
    if (!moving || running.current) return;
    const waiting = new Set(moving);
    feed.setSelected(feed.files.filter((file) => waiting.has(file.id)).map((file) => file.id));
    setMoving(null);
  }
  /** Saves a move and shows it. After a failure, `keep` gets the files that were not moved. */
  async function save(ids: string[], to: Destination, keep?: (left: string[]) => void) {
    const batches = requestBatches(ids);
    // Each part goes in front of the one before it, so the last one has to go first.
    if (to === 'start') batches.reverse();
    const left = new Set(ids);
    try {
      for (const batch of batches) {
        await shelfApi(address, {
          method: 'POST',
          body: JSON.stringify({ ids: batch, ...(typeof to === 'string' ? { to } : to) }),
        });
        batch.forEach((id) => left.delete(id));
      }
    } catch (error) {
      keep?.(ids.filter((id) => left.has(id)));
      if (left.size < ids.length) uploads.refresh();
      throw error;
    }
    if (!feed.place(ids, to)) uploads.refresh();
  }
  const place = (to: Destination) =>
    run(async () => {
      if (!moving) return;
      // What a failure leaves keeps waiting, so choosing a place again finishes the job.
      await save(moving, to, setMoving);
      setMoving(null);
      uploads.notify(t('moved', { count: moving.length }));
    });
  const drop = (ids: string[], to: Destination) => run(() => save(ids, to));
  const reset = () =>
    run(async () => {
      await shelfApi(address, { method: 'DELETE' });
      setConfirming(false);
      setMoving(null);
      feed.setOrder(null);
      uploads.refresh();
    });

  const latestCancel = useRef(cancel);
  useEffect(() => {
    latestCancel.current = cancel;
  });
  const waiting = moving !== null;
  useEffect(() => {
    if (!waiting) return;
    const escape = (event: KeyboardEvent) => {
      // An open menu or dialog closes first.
      if (event.key === 'Escape' && !event.defaultPrevented) latestCancel.current();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [waiting]);

  return { moving, saving, start, cancel, place, drop, confirming, setConfirming, reset };
}

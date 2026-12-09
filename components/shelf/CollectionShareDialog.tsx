'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { FormError } from '@/components/ui/FormError';
import type { LibraryCollection } from '@/types/library';
import { Dialog } from './Dialog';
import { CollectionShareSettingsForm, type ShareSettingsBody } from './CollectionShareSettingsForm';
import { shelfApi } from './api';
import { useShelfUploads } from './ShelfUploads';

type ShareResponse = { collection: LibraryCollection; shareUrl: string | null };
type BusyAction = 'save' | null;

export function CollectionShareDialog({
  collection,
  returnFocusRef,
  onChange,
  onClose,
}: {
  collection: LibraryCollection;
  // The menu item that opened the dialog is gone when it closes; focus returns here instead.
  returnFocusRef?: RefObject<HTMLElement | null>;
  onChange: (collection: LibraryCollection) => void;
  onClose: () => void;
}) {
  const t = useTranslations('shelf');
  const { notify } = useShelfUploads();
  const [current, setCurrent] = useState(collection);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState('');
  const [closeAfterSave, setCloseAfterSave] = useState(false);
  const closeRequestRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!closeAfterSave || busy) return;
    setCloseAfterSave(false);
    closeRequestRef.current?.();
  }, [busy, closeAfterSave]);

  function commit(response: ShareResponse) {
    setCurrent(response.collection);
    onChange(response.collection);
  }

  async function request(action: BusyAction, body: object) {
    setBusy(action);
    setError('');
    try {
      const response = await shelfApi<ShareResponse>(`/api/v1/collections/${current.id}/share`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      commit(response);
      return response;
    } catch {
      setError(t('collectionShareFailed'));
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings(body: ShareSettingsBody) {
    const response = await request('save', body);
    if (response) {
      notify(t('collectionShareSettingsUpdated'));
      setCloseAfterSave(true);
    }
    return Boolean(response);
  }

  return (
    <Dialog
      mobilePresentation="sheet"
      canClose={!busy}
      title={t('collectionSharingSettings')}
      onClose={onClose}
      closeRequestRef={closeRequestRef}
      fallbackFocusRef={returnFocusRef}
    >
      <div className="collection-share-dialog dialog-layout-body">
        {error && <FormError message={error} />}
        <CollectionShareSettingsForm
          collection={current}
          busy={Boolean(busy)}
          onSave={saveSettings}
          onClose={() => closeRequestRef.current?.()}
        />
      </div>
    </Dialog>
  );
}

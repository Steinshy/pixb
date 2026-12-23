'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { FormError } from '@/components/ui/FormError';
import { Dialog } from './Dialog';
import {
  CollectionShareSettingsForm,
  type ShareSettings,
  type ShareSettingsBody,
} from './CollectionShareSettingsForm';
import { useShelfUploads } from './ShelfUploads';

/** The password, expiry and downloads of a shared file or collection. */
export function ShareSettingsDialog({
  settings,
  failure,
  returnFocusRef,
  onSave,
  onClose,
}: {
  settings: ShareSettings;
  /** What to say when saving fails. */
  failure: string;
  // The menu item that opened the dialog is gone when it closes; focus returns here instead.
  returnFocusRef?: RefObject<HTMLElement | null>;
  onSave: (body: ShareSettingsBody) => Promise<ShareSettings>;
  onClose: () => void;
}) {
  const t = useTranslations('shelf');
  const { notify } = useShelfUploads();
  const [current, setCurrent] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [closeAfterSave, setCloseAfterSave] = useState(false);
  const closeRequestRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!closeAfterSave || busy) return;
    setCloseAfterSave(false);
    closeRequestRef.current?.();
  }, [busy, closeAfterSave]);

  async function save(body: ShareSettingsBody) {
    setBusy(true);
    setError('');
    try {
      setCurrent(await onSave(body));
      notify(t('collectionShareSettingsUpdated'));
      setCloseAfterSave(true);
      return true;
    } catch {
      setError(failure);
      return false;
    } finally {
      setBusy(false);
    }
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
          settings={current}
          busy={busy}
          onSave={save}
          onClose={() => closeRequestRef.current?.()}
        />
      </div>
    </Dialog>
  );
}

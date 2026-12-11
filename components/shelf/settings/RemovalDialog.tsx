'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { Button } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { shelfApi } from '../api';
import { Dialog } from '../Dialog';

type Confirmation = { url: string; warning: string; name: string };

export function useRemoval(setBusy: (busy: boolean) => void, reload: () => void) {
  const t = useTranslations('shelf');
  const [removing, setRemoving] = useState<string | null>(null),
    [confirmation, setConfirmation] = useState<Confirmation | null>(null),
    [removalError, setRemovalError] = useState('');
  function remove(url: string, warning: string, name: string) {
    setRemovalError('');
    setConfirmation({ url, warning, name });
  }
  async function confirmRemoval() {
    // Only the open, idle confirmation dialog can submit.
    const { url } = confirmation as Confirmation;
    setRemovalError('');
    setBusy(true);
    setRemoving(url);
    try {
      await shelfApi(url, { method: 'DELETE' });
      setConfirmation(null);
      reload();
    } catch {
      setRemovalError(t('requestFailed'));
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }
  return {
    removing,
    confirmation,
    removalError,
    remove,
    confirmRemoval,
    cancel: () => setConfirmation(null),
  };
}

export function RemovalDialog({
  removal,
  busy,
}: {
  removal: ReturnType<typeof useRemoval>;
  busy: boolean;
}) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common');
  const { confirmation, removalError, confirmRemoval, cancel } = removal;
  if (!confirmation) return null;
  const action =
    confirmation.warning === 'sessionWarning'
      ? 'revokeSession'
      : confirmation.warning === 'keyWarning'
        ? 'revokeKey'
        : 'deleteUser';
  return (
    <Dialog
      mobilePresentation="sheet"
      title={t(action === 'deleteUser' ? 'confirmDeleteUser' : action)}
      canClose={!busy}
      onClose={cancel}
    >
      <div className="shelf-form">
        <p>{t(confirmation.warning, { name: confirmation.name })}</p>
        {removalError && <p role="alert">{removalError}</p>}
        <div className="settings-confirm-actions">
          <Button isDisabled={busy} onPress={cancel}>
            {tc('cancel')}
          </Button>
          <ActionButton
            primary
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => void confirmRemoval()}
          >
            {busy && <LoadingMark size={18} />}
            {t(action)}
          </ActionButton>
        </div>
      </div>
    </Dialog>
  );
}

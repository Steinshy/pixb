import { useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { Button } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { Dialog } from '../Dialog';

export function ResetOrderDialog({
  busy,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  return (
    <Dialog
      mobilePresentation="sheet"
      canClose={!busy}
      title={t('confirmResetOrder')}
      onClose={onClose}
    >
      <form
        className="shelf-form dialog-layout-body"
        onSubmit={(event) => {
          event.preventDefault();
          void onConfirm();
        }}
      >
        <div className="dialog-scroll-body">
          <p>{t('resetOrderHint')}</p>
        </div>
        <div className="dialog-actions">
          <Button isDisabled={busy} onPress={onClose}>
            {tc('cancel')}
          </Button>
          <ActionButton primary type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && <LoadingMark size={18} />}
            {t('resetOrder')}
          </ActionButton>
        </div>
      </form>
    </Dialog>
  );
}

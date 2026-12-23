import { useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { Button } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { LibraryFile } from '@/types/library';
import { Dialog } from '../Dialog';
import { AffectedFiles } from './AffectedFiles';

export function DeleteNowDialog({
  files,
  busy,
  onClose,
  onConfirm,
}: {
  files: LibraryFile[];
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
      title={t('confirmDeleteNow', { count: files.length })}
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
          <AffectedFiles files={files} />
          <p>{t('deleteNowWarning')}</p>
        </div>
        <div className="dialog-actions">
          <Button isDisabled={busy} onPress={onClose}>
            {tc('cancel')}
          </Button>
          <ActionButton primary type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && <LoadingMark size={18} />}
            {tc('delete')}
          </ActionButton>
        </div>
      </form>
    </Dialog>
  );
}

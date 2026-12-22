import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Pencil, Trash2 } from 'lucide-react';
import { IconButton } from '@/components/ui/ShelfButtons';
import { CollectionShareMenu } from '../CollectionShareMenu';

export function CollectionTools({
  shared,
  busy,
  deleteLocked,
  triggerRef,
  onCopy,
  onSettings,
  onStop,
  onEdit,
  onDelete,
}: {
  shared: boolean;
  busy: boolean;
  /** Deleting is switched off, as in a browse-only demo. */
  deleteLocked: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onCopy: () => void;
  onSettings: () => void;
  onStop: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <div className="collection-tools">
      <CollectionShareMenu
        shared={shared}
        busy={busy}
        triggerRef={triggerRef}
        onCopy={onCopy}
        onSettings={onSettings}
        onStop={onStop}
      />
      <IconButton aria-label={t('editCollection')} onClick={onEdit}>
        <Pencil size={15} aria-hidden="true" />
      </IconButton>
      <IconButton aria-label={t('deleteCollection')} disabled={deleteLocked} onClick={onDelete}>
        <Trash2 size={15} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

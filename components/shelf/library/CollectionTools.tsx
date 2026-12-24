import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine, Pencil, Trash2 } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { IconButton } from '@/components/ui/ShelfButtons';
import { CollectionShareMenu } from '../CollectionShareMenu';

export function CollectionTools({
  shared,
  busy,
  deleteLocked,
  empty,
  downloading,
  triggerRef,
  onCopy,
  onSettings,
  onStop,
  onDownload,
  onEdit,
  onDelete,
  children,
}: {
  shared: boolean;
  busy: boolean;
  /** Deleting is switched off, as in a browse-only demo. */
  deleteLocked: boolean;
  /** Nothing to download yet. */
  empty: boolean;
  downloading: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onCopy: () => void;
  onSettings: () => void;
  onStop: () => void;
  onDownload: () => void;
  onEdit: () => void;
  onDelete: () => void;
  children?: ReactNode;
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
      {children}
      <IconButton
        aria-label={t('downloadAll')}
        aria-busy={downloading || undefined}
        disabled={empty}
        onClick={onDownload}
      >
        {downloading ? <LoadingMark size={15} /> : <ArrowDownToLine size={15} aria-hidden="true" />}
      </IconButton>
      <IconButton aria-label={t('editCollection')} onClick={onEdit}>
        <Pencil size={15} aria-hidden="true" />
      </IconButton>
      <IconButton aria-label={t('deleteCollection')} disabled={deleteLocked} onClick={onDelete}>
        <Trash2 size={15} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

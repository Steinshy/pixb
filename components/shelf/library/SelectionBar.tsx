import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine, Layers, Trash2, X } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton, IconButton, TextButton } from '@/components/ui/ShelfButtons';

/** The bar over a selection; its actions depend on the page. */
export function SelectionFrame({
  count,
  onSelectLoaded,
  onClear,
  children,
}: {
  count: number;
  onSelectLoaded: () => void;
  onClear: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('shelf');
  return (
    <MotionPresence present={count > 0} className="selection-presence">
      <div className="selection-bar">
        <strong>{t('selectedCount', { count })}</strong>
        <TextButton onClick={onSelectLoaded}>{t('selectLoaded')}</TextButton>
        {children}
        <IconButton aria-label={t('clearSelection')} onClick={onClear}>
          <X size={16} />
        </IconButton>
      </div>
    </MotionPresence>
  );
}

export function SelectionBar({
  count,
  deleteLocked,
  downloading,
  onSelectLoaded,
  onDownload,
  onOrganize,
  onDelete,
  onClear,
}: {
  count: number;
  /** Deleting is switched off, as in a browse-only demo. */
  deleteLocked: boolean;
  downloading: boolean;
  onSelectLoaded: () => void;
  onDownload: () => void;
  onOrganize: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <SelectionFrame count={count} onSelectLoaded={onSelectLoaded} onClear={onClear}>
      <ActionButton aria-busy={downloading || undefined} onClick={onDownload}>
        {downloading ? <LoadingMark size={15} /> : <ArrowDownToLine size={15} />}
        {t('downloadSelected')}
      </ActionButton>
      <ActionButton onClick={onOrganize}>
        <Layers size={15} />
        {t('organize')}
      </ActionButton>
      <ActionButton disabled={deleteLocked} onClick={onDelete}>
        <Trash2 size={15} />
        {t('deleteFiles', { count })}
      </ActionButton>
    </SelectionFrame>
  );
}

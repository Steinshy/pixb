import { useTranslations } from 'next-intl';
import { Layers, Trash2, X } from 'lucide-react';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton, IconButton, TextButton } from '@/components/ui/ShelfButtons';

export function SelectionBar({
  count,
  deleteLocked,
  onSelectLoaded,
  onOrganize,
  onDelete,
  onClear,
}: {
  count: number;
  /** Deleting is switched off, as in a browse-only demo. */
  deleteLocked: boolean;
  onSelectLoaded: () => void;
  onOrganize: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <MotionPresence present={count > 0} className="selection-presence">
      <div className="selection-bar">
        <strong>{t('selectedCount', { count })}</strong>
        <TextButton onClick={onSelectLoaded}>{t('selectLoaded')}</TextButton>
        <ActionButton onClick={onOrganize}>
          <Layers size={15} />
          {t('organize')}
        </ActionButton>
        <ActionButton disabled={deleteLocked} onClick={onDelete}>
          <Trash2 size={15} />
          {t('deleteFiles', { count })}
        </ActionButton>
        <IconButton aria-label={t('clearSelection')} onClick={onClear}>
          <X size={16} />
        </IconButton>
      </div>
    </MotionPresence>
  );
}

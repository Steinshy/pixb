import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine, CalendarDays, Layers, Trash2, X } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton, IconButton, TextButton } from '@/components/ui/ShelfButtons';
import { LiquidHeart } from '../LiquidHeart';
import type { useLibrary } from './useLibrary';
import type { FileAction } from './useLibraryDialog';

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
        <div className="selection-actions">{children}</div>
        <IconButton aria-label={t('clearSelection')} onClick={onClear}>
          <X size={16} />
        </IconButton>
      </div>
    </MotionPresence>
  );
}

export function SelectionBar({ library }: { library: ReturnType<typeof useLibrary> }) {
  const t = useTranslations('shelf');
  const { uploads, feed, favoriteSelection, downloads, dialog } = library;
  const { files, selected, setSelected, setViewed } = feed;
  const count = selected.length;
  const downloading = downloads.preparing === 'selection';
  const open = (action: FileAction) => {
    setViewed(null);
    dialog.openAction(action);
  };
  return (
    <SelectionFrame
      count={count}
      onSelectLoaded={() => setSelected(files.map((file) => file.id))}
      onClear={() => setSelected([])}
    >
      <ActionButton
        aria-busy={downloading || undefined}
        onClick={() => void downloads.downloadSelection(selected)}
      >
        {downloading ? <LoadingMark size={15} /> : <ArrowDownToLine size={15} />}
        <span className="selection-action-label">{t('downloadSelected')}</span>
      </ActionButton>
      <ActionButton
        aria-busy={favoriteSelection.saving || undefined}
        onClick={() => void favoriteSelection.toggle()}
      >
        {/* Full once every selected file is a favorite; pressing it then takes them out. */}
        <LiquidHeart filled={favoriteSelection.all} size={15} />
        <span className="selection-action-label">
          {t(favoriteSelection.all ? 'unfavorite' : 'favorite')}
        </span>
      </ActionButton>
      <ActionButton onClick={() => open('organize')}>
        <Layers size={15} />
        <span className="selection-action-label">{t('organize')}</span>
      </ActionButton>
      <ActionButton onClick={() => open('date')}>
        <CalendarDays size={15} />
        <span className="selection-action-label">{t('changeDate')}</span>
      </ActionButton>
      {/* Deleting is switched off in a browse-only demo. */}
      <ActionButton disabled={uploads.readOnly} onClick={() => open('delete')}>
        <Trash2 size={15} />
        <span className="selection-action-label">{t('deleteFiles', { count })}</span>
      </ActionButton>
    </SelectionFrame>
  );
}

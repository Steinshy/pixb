import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  CalendarDays,
  Layers,
  Move,
  Trash2,
  X,
} from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton, IconButton, TextButton } from '@/components/ui/ShelfButtons';
import { LiquidHeart } from '../LiquidHeart';
import type { useLibrary } from './useLibrary';
import type { FileAction } from './useLibraryDialog';

/** The bar over a selection; its actions depend on the page. */
export function SelectionFrame({
  count,
  intro,
  onSelectLoaded,
  clearLabel,
  onClear,
  children,
}: {
  count: number;
  /** Replaces the number of selected files and the button that selects every loaded one. */
  intro?: ReactNode;
  onSelectLoaded?: () => void;
  clearLabel?: string;
  onClear: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('shelf');
  return (
    <MotionPresence present={count > 0} className="selection-presence">
      <div className="selection-bar">
        {intro ?? (
          <>
            <strong>{t('selectedCount', { count })}</strong>
            <TextButton onClick={onSelectLoaded}>{t('selectLoaded')}</TextButton>
          </>
        )}
        <div className="selection-actions">{children}</div>
        <IconButton aria-label={clearLabel ?? t('clearSelection')} onClick={onClear}>
          <X size={16} />
        </IconButton>
      </div>
    </MotionPresence>
  );
}

export function SelectionBar({
  library,
  collectionId,
}: {
  library: ReturnType<typeof useLibrary>;
  collectionId?: string;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const { uploads, feed, favoriteSelection, arrange, downloads, dialog } = library;
  const { files, selected, setSelected, setViewed } = feed;
  const count = selected.length;
  const downloading = downloads.preparing === 'selection';
  const open = (action: FileAction) => {
    setViewed(null);
    dialog.openAction(action);
  };
  if (arrange.moving)
    return (
      <SelectionFrame
        count={arrange.moving.length}
        intro={
          <p className="selection-moving" role="status">
            <strong>{t('moving', { count: arrange.moving.length })}</strong>
            <span>{t('moveHint', { count: arrange.moving.length })}</span>
          </p>
        }
        clearLabel={tc('cancel')}
        onClear={arrange.cancel}
      >
        {/* The button that started this is gone, so focus goes on from here. */}
        <ActionButton
          key="start"
          autoFocus
          aria-busy={arrange.saving || undefined}
          onClick={() => void arrange.place('start')}
        >
          <ArrowLeftToLine size={15} />
          {t('moveToStart')}
        </ActionButton>
        <ActionButton
          aria-busy={arrange.saving || undefined}
          onClick={() => void arrange.place('end')}
        >
          <ArrowRightToLine size={15} />
          {t('moveToEnd')}
        </ActionButton>
      </SelectionFrame>
    );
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
      {collectionId && (
        <ActionButton onClick={arrange.start}>
          <Move size={15} />
          <span className="selection-action-label">{t('move')}</span>
        </ActionButton>
      )}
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

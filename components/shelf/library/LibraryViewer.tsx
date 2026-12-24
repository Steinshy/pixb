import type { Dispatch, SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowDownToLine,
  ArrowUpRight,
  CalendarDays,
  Copy,
  ImageMinus,
  ImagePlus,
  Layers,
  Link2Off,
  Pencil,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { LibraryCollection, LibraryFile } from '@/types/library';
import { ActionButton, IconButton, TextButton } from '@/components/ui/ShelfButtons';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { LiquidHeart } from '../LiquidHeart';
import { MobileLibraryViewer } from '../MobileLibraryViewer';
import { DesktopMediaViewer } from '../ViewerMedia';
import type { LibraryAction } from './useLibraryDialog';
import { useViewerKeys } from './useViewerKeys';

export function LibraryViewer({
  viewed,
  setViewed,
  files,
  mobile,
  action,
  busy,
  deleteLocked,
  sharingOperation,
  savingCover,
  coverTarget,
  onFavorite,
  onCopy,
  onRevoke,
  onToggleCover,
  onAction,
}: {
  viewed: LibraryFile;
  setViewed: Dispatch<SetStateAction<LibraryFile | null>>;
  files: LibraryFile[];
  mobile: boolean;
  action: LibraryAction;
  busy: boolean;
  /** Deleting is switched off, as in a browse-only demo. */
  deleteLocked: boolean;
  sharingOperation: 'copy' | 'revoke' | null;
  savingCover: boolean;
  coverTarget: { collection: LibraryCollection; file: LibraryFile; isCover: boolean } | null;
  onFavorite: (file: LibraryFile) => void;
  onCopy: (file: LibraryFile) => void;
  onRevoke: (file: LibraryFile) => void;
  onToggleCover: () => void;
  onAction: (action: LibraryAction) => void;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const index = files.findIndex((file) => file.id === viewed.id);
  const close = () => setViewed(null);
  const navigate = (direction: number) =>
    setViewed(files[(index + direction + files.length) % files.length]);
  useViewerKeys(!action, navigate);
  if (mobile)
    return (
      <MobileLibraryViewer
        deleteLocked={deleteLocked}
        inactive={!!action}
        file={viewed}
        previousFile={files[(index - 1 + files.length) % files.length]}
        nextFile={files[(index + 1) % files.length]}
        position={index + 1}
        total={files.length}
        busy={busy}
        sharingOperation={sharingOperation}
        onClose={close}
        onNavigate={navigate}
        onFavorite={() => onFavorite(viewed)}
        onCopy={() => onCopy(viewed)}
        onRevoke={() => onRevoke(viewed)}
        onAction={onAction}
        cover={coverTarget ? { isCover: coverTarget.isCover, onToggle: onToggleCover } : undefined}
      />
    );
  if (action) return null;
  return (
    <DesktopMediaViewer
      file={viewed}
      position={index + 1}
      total={files.length}
      onClose={close}
      onNavigate={navigate}
      actions={
        <>
          <IconButton
            aria-label={t(viewed.favorite ? 'unfavorite' : 'favorite')}
            aria-pressed={viewed.favorite}
            onClick={() => onFavorite(viewed)}
          >
            <LiquidHeart key={viewed.id} filled={viewed.favorite} size={18} />
          </IconButton>
          <a className="icon-button" aria-label={t('download')} href={viewed.links.download}>
            <ArrowDownToLine size={18} />
          </a>
          <ActionButton
            primary
            disabled={busy}
            aria-busy={sharingOperation === 'copy' || undefined}
            onClick={() => onCopy(viewed)}
          >
            {sharingOperation === 'copy' ? <LoadingMark size={18} /> : <Copy size={15} />}
            {t('share')}
          </ActionButton>
        </>
      }
      secondaryActions={
        <>
          <TextButton onClick={() => onAction('rename')}>
            <Pencil size={14} />
            {tc('rename')}
          </TextButton>
          <TextButton onClick={() => onAction('organize')}>
            <Layers size={14} />
            {t('organize')}
          </TextButton>
          <TextButton onClick={() => onAction('date')}>
            <CalendarDays size={14} />
            {t('changeDate')}
          </TextButton>
          {coverTarget && (
            <TextButton
              disabled={busy}
              aria-busy={savingCover || undefined}
              onClick={onToggleCover}
            >
              {coverTarget.isCover ? <ImageMinus size={14} /> : <ImagePlus size={14} />}
              {t(coverTarget.isCover ? 'removeCover' : 'setAsCover')}
            </TextButton>
          )}
          {viewed.shared && (
            <>
              <a className="text-button" target="_blank" rel="noreferrer" href={viewed.links.share}>
                {t('preview')}
                <ArrowUpRight size={14} />
              </a>
              <TextButton disabled={busy} onClick={() => onAction('share')}>
                <SlidersHorizontal size={14} />
                {t('collectionSharingSettings')}
              </TextButton>
              <TextButton
                className="sharing-revoke"
                disabled={busy}
                aria-busy={sharingOperation === 'revoke' || undefined}
                onClick={() => onRevoke(viewed)}
              >
                {sharingOperation === 'revoke' ? <LoadingMark size={18} /> : <Link2Off size={14} />}
                {t('stopSharing')}
              </TextButton>
            </>
          )}
          <TextButton disabled={deleteLocked} onClick={() => onAction('delete')}>
            <Trash2 size={14} />
            {tc('delete')}
          </TextButton>
        </>
      }
    />
  );
}

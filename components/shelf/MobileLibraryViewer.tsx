'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine, Info, MoreHorizontal, Share2 } from 'lucide-react';
import type { MediaDisplayFile } from '@/types/library';
import { Dialog } from './Dialog';
import { RecipientImage, type MediaDimensions } from './RecipientImage';
import { LiquidHeart } from './LiquidHeart';
import { SwipeMedia } from './viewer/SwipeMedia';
import { MobileViewerSheet } from './viewer/MobileViewerSheet';
import { ViewerPagination } from './viewer/ViewerPagination';
import { IconButton } from '@/components/ui/ShelfButtons';
import { useSidewaysLayout } from '@/lib/hooks/useMobileLayout';
import type { FileAction } from './library/useLibraryDialog';

type Props = {
  inactive?: boolean;
  file: MediaDisplayFile;
  previousFile?: MediaDisplayFile;
  nextFile?: MediaDisplayFile;
  position: number;
  total: number;
  busy?: boolean;
  /** Deleting is switched off, as in a browse-only demo. */
  deleteLocked?: boolean;
  sharingOperation?: 'copy' | 'revoke' | null;
  canNavigatePrevious?: boolean;
  canNavigateNext?: boolean;
  /** The next file is still loading: the arrow waits visibly instead of fading out. */
  loadingNext?: boolean;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onFavorite?: () => void;
  onCopy?: () => void;
  onRevoke?: () => void;
  onAction?: (action: FileAction) => void;
  // Present only inside a collection, for pictures and videos.
  cover?: { isCover: boolean; onToggle: () => void };
};

export function MobileLibraryViewer({
  inactive = false,
  file,
  previousFile,
  nextFile,
  position,
  total,
  busy = false,
  deleteLocked = false,
  sharingOperation = null,
  canNavigatePrevious = true,
  canNavigateNext = true,
  loadingNext = false,
  onClose,
  onNavigate,
  onFavorite,
  onCopy,
  onRevoke,
  onAction,
  cover,
}: Props) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common');
  const [sheet, setSheet] = useState<'details' | 'actions' | 'share' | null>(null);
  const [dimensions, setDimensions] = useState<(MediaDimensions & { id: string }) | null>(null);
  const ready = useCallback(
    (size: MediaDimensions) => setDimensions({ ...size, id: file.id }),
    [file.id],
  );
  const navigate = (direction: -1 | 1) => {
    if (
      total > 1 &&
      ((direction === -1 && canNavigatePrevious) ||
        (direction === 1 && canNavigateNext && !loadingNext))
    )
      onNavigate(direction);
  };
  const manage = (action: FileAction) => {
    setSheet(null);
    onAction?.(action);
  };
  const favorite = 'favorite' in file && file.favorite === true;
  const publicActions = !onFavorite && !onCopy;
  const sideways = useSidewaysLayout();
  const detailsLabel = `${t('viewerDetails')}: ${file.name}`;
  const more = onAction && (
    <IconButton aria-label={t('viewerMore')} onClick={() => setSheet('actions')}>
      <MoreHorizontal size={22} />
    </IconButton>
  );
  // Sideways the bar is short on room, so these join the zoom button over the picture.
  const tools = sideways && (
    <>
      <IconButton aria-label={detailsLabel} onClick={() => setSheet('details')}>
        <Info size={19} />
      </IconButton>
      {more}
    </>
  );
  return (
    <>
      <Dialog
        title={file.name}
        headerTitle={t('viewerPosition', { current: position, total })}
        onClose={onClose}
        wide
        mobilePresentation="fullscreen"
        inactive={sheet !== null || inactive}
      >
        <div className="mobile-viewer-media" data-kind={file.kind}>
          <div className="mobile-viewer-canvas">
            {file.kind === 'image' ? (
              <RecipientImage
                file={file}
                onDimensions={ready}
                controls={tools}
                onNavigate={navigate}
                compactTools
                previousFile={total > 1 ? previousFile : undefined}
                nextFile={total > 1 ? nextFile : undefined}
              />
            ) : (
              <SwipeMedia file={file} onNavigate={navigate} />
            )}
          </div>
          {tools && file.kind !== 'image' && <div className="recipient-tools">{tools}</div>}
          {total > 1 && (
            <ViewerPagination
              canPrevious={canNavigatePrevious}
              canNext={canNavigateNext}
              loadingNext={loadingNext}
              onNavigate={navigate}
            />
          )}
        </div>
        <footer className="mobile-viewer-footer">
          <div className="mobile-viewer-file">
            {sideways ? (
              <p className="mobile-viewer-caption">
                <span>{file.name}</span>
              </p>
            ) : (
              <>
                <button
                  className="mobile-viewer-caption"
                  aria-label={detailsLabel}
                  onClick={() => setSheet('details')}
                >
                  <span>{file.name}</span>
                  <Info size={18} aria-hidden="true" />
                </button>
                {more}
              </>
            )}
          </div>
          {(onFavorite || file.links.download || onCopy) && (
            <div
              className={`mobile-viewer-actions${publicActions ? ' mobile-viewer-public-actions' : ''}`}
            >
              {onFavorite && (
                <button
                  className={favorite ? 'is-favorite' : ''}
                  aria-label={t(favorite ? 'unfavorite' : 'favorite')}
                  aria-pressed={favorite}
                  onClick={onFavorite}
                >
                  <LiquidHeart key={file.id} filled={favorite} size={22} />
                  <span>{t('viewerFavorite')}</span>
                </button>
              )}
              {file.links.download && (
                <a href={file.links.download} aria-label={t('download')}>
                  <ArrowDownToLine size={22} />
                  <span>{tc('download')}</span>
                </a>
              )}
              {onCopy && (
                <button className="mobile-viewer-share" onClick={() => setSheet('share')}>
                  <Share2 size={21} />
                  <span>{tc('share')}</span>
                </button>
              )}
            </div>
          )}
        </footer>
      </Dialog>
      {sheet && !inactive && (
        <MobileViewerSheet
          sheet={sheet}
          file={file}
          dimensions={dimensions}
          busy={busy}
          sharingOperation={sharingOperation}
          cover={cover}
          onCopy={onCopy}
          onRevoke={onRevoke}
          deleteLocked={deleteLocked}
          onManage={manage}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}

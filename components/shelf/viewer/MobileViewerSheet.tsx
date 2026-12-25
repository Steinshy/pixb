'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatFileSize } from '@/lib/utils/fileSize';
import {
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
import type { MediaDisplayFile } from '@/types/library';
import { Dialog } from '../Dialog';
import { LoadingMark } from '@/components/ui/LoadingMark';
import type { MediaDimensions } from '../RecipientImage';
import type { FileAction } from '../library/useLibraryDialog';

export function MobileViewerSheet({
  sheet,
  file,
  dimensions,
  busy,
  deleteLocked,
  sharingOperation,
  cover,
  onCopy,
  onRevoke,
  onManage,
  onClose,
}: {
  sheet: 'details' | 'actions' | 'share';
  file: MediaDisplayFile;
  dimensions: (MediaDimensions & { id: string }) | null;
  busy: boolean;
  deleteLocked: boolean;
  sharingOperation: 'copy' | 'revoke' | null;
  cover?: { isCover: boolean; onToggle: () => void };
  onCopy?: () => void;
  onRevoke?: () => void;
  onManage: (action: FileAction) => void;
  onClose: () => void;
}) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common'),
    locale = useLocale();
  // The stored size is the file's own; what loaded can be a smaller preview of it.
  const shownDimensions = file.dimensions ?? (dimensions?.id === file.id ? dimensions : null);
  const shared = 'shared' in file && file.shared === true;
  const shareUrl =
    'share' in file.links && typeof file.links.share === 'string' ? file.links.share : null;
  return (
    <Dialog
      title={
        sheet === 'details' ? t('viewerDetails') : sheet === 'share' ? tc('share') : t('viewerMore')
      }
      mobilePresentation="sheet"
      onClose={onClose}
      canClose={!busy}
    >
      <div className="mobile-viewer-sheet-body">
        {sheet === 'details' ? (
          <dl className="mobile-viewer-details">
            <div>
              <dt>{t('viewerName')}</dt>
              <dd>{file.name}</dd>
            </div>
            <div>
              <dt>{t('viewerType')}</dt>
              <dd>{file.mime}</dd>
            </div>
            <div>
              <dt>{t('viewerSize')}</dt>
              <dd>
                {t('viewerSizeValue', {
                  size: formatFileSize(file.size, locale),
                })}
              </dd>
            </div>
            {shownDimensions && (
              <div>
                <dt>{t('viewerResolution')}</dt>
                <dd>{t('viewerDimensions', shownDimensions)}</dd>
              </div>
            )}
          </dl>
        ) : sheet === 'actions' ? (
          <div className="mobile-viewer-sheet-actions">
            <button onClick={() => onManage('rename')}>
              <Pencil size={18} />
              {tc('rename')}
            </button>
            <button onClick={() => onManage('organize')}>
              <Layers size={18} />
              {t('organize')}
            </button>
            <button onClick={() => onManage('date')}>
              <CalendarDays size={18} />
              {t('changeDate')}
            </button>
            {cover && (
              <button
                disabled={busy}
                onClick={() => {
                  onClose();
                  cover.onToggle();
                }}
              >
                {cover.isCover ? <ImageMinus size={18} /> : <ImagePlus size={18} />}
                {t(cover.isCover ? 'removeCover' : 'setAsCover')}
              </button>
            )}
            <button
              className="mobile-viewer-danger"
              disabled={deleteLocked}
              onClick={() => onManage('delete')}
            >
              <Trash2 size={18} />
              {tc('delete')}
            </button>
          </div>
        ) : (
          <div className="mobile-viewer-sheet-actions">
            <button
              disabled={busy}
              aria-busy={sharingOperation === 'copy' || undefined}
              onClick={onCopy}
            >
              {sharingOperation === 'copy' ? <LoadingMark size={18} /> : <Copy size={18} />}
              {t('share')}
            </button>
            {shared && shareUrl && onRevoke && (
              <>
                <a href={shareUrl} target="_blank" rel="noreferrer">
                  <ArrowUpRight size={18} />
                  {t('preview')}
                </a>
                <button disabled={busy} onClick={() => onManage('share')}>
                  <SlidersHorizontal size={18} />
                  {t('collectionSharingSettings')}
                </button>
                <button
                  className="sharing-revoke"
                  disabled={busy}
                  aria-busy={sharingOperation === 'revoke' || undefined}
                  onClick={onRevoke}
                >
                  {sharingOperation === 'revoke' ? (
                    <LoadingMark size={18} />
                  ) : (
                    <Link2Off size={18} />
                  )}
                  {t('stopSharing')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

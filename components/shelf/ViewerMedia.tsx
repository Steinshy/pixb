'use client';

import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { MediaDisplayFile } from '@/types/library';
import { formatFileSize } from '@/lib/utils/fileSize';
import { Dialog } from './Dialog';
import { FilePreview } from './FilePreview';

/** Animate the media stage itself so the dialog and its controls resize together. */
export function ViewerMedia({ file, children }: { file: MediaDisplayFile; children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const errorFrame = useRef<number | null>(null);
  const measure = useCallback(() => {
    // Both refs stay attached while measuring: observers and frames are released on unmount.
    const stageElement = stage.current as HTMLDivElement;
    const contentElement = content.current as HTMLDivElement;
    const image = contentElement.querySelector('img');
    // The clip of a Live Photo loads only when it is played; its still sets the height.
    const video = contentElement.querySelector('video:not(.live-clip)') as HTMLVideoElement | null;
    // A new file's unloaded placeholder must not collapse the previous stage; a picture of known
    // size already holds its final shape.
    if (image && !image.complete && !image.hasAttribute('width')) return;
    if (video && video.readyState === 0) return;
    const height = contentElement.offsetHeight;
    if (height > 0) stageElement.style.height = `${height}px`;
  }, []);

  useLayoutEffect(() => {
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(content.current as HTMLDivElement);
    return () => {
      observer?.disconnect();
      if (errorFrame.current !== null) cancelAnimationFrame(errorFrame.current);
    };
  }, [measure]);

  useLayoutEffect(measure, [file.id, measure]);

  return (
    <div className="viewer-image viewer-media-stage" ref={stage}>
      <div
        className="viewer-media-content"
        ref={content}
        onLoadCapture={measure}
        onLoadedMetadataCapture={measure}
        onErrorCapture={() => {
          // Let FilePreview commit its fallback before measuring it.
          if (errorFrame.current !== null) cancelAnimationFrame(errorFrame.current);
          errorFrame.current = requestAnimationFrame(measure);
        }}
      >
        <FilePreview key={file.id} file={file} />
      </div>
      {children}
    </div>
  );
}

export function DesktopMediaViewer({
  file,
  position,
  total,
  canNavigatePrevious = true,
  canNavigateNext = true,
  loadingNext = false,
  onClose,
  onNavigate,
  actions,
  secondaryActions,
}: {
  file: MediaDisplayFile;
  position: number;
  total: number;
  canNavigatePrevious?: boolean;
  canNavigateNext?: boolean;
  /** The next file is still loading: the arrow waits visibly instead of fading out. */
  loadingNext?: boolean;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  actions?: ReactNode;
  secondaryActions?: ReactNode;
}) {
  const t = useTranslations('shelf');
  const locale = useLocale();
  return (
    <Dialog
      title={file.name}
      headerTitle={t('viewerPosition', { current: position, total })}
      onClose={onClose}
      wide
    >
      <ViewerMedia file={file}>
        {total > 1 && (
          <>
            <button
              className="viewer-prev"
              disabled={!canNavigatePrevious}
              aria-label={t('previous')}
              onClick={() => onNavigate(-1)}
            >
              <ArrowLeft size={18} />
            </button>
            <button
              className="viewer-next"
              disabled={!canNavigateNext || loadingNext}
              aria-busy={loadingNext || undefined}
              aria-label={t('next')}
              onClick={() => onNavigate(1)}
            >
              <ArrowRight size={18} />
            </button>
          </>
        )}
      </ViewerMedia>
      <div className="viewer-info">
        <div>
          <h2>{file.name}</h2>
          <small>
            {t('fileDetails', {
              size: formatFileSize(file.size, locale),
              type: file.mime,
            })}
          </small>
        </div>
        {actions && <div className="viewer-actions">{actions}</div>}
      </div>
      {secondaryActions && <div className="file-secondary-actions">{secondaryActions}</div>}
    </Dialog>
  );
}

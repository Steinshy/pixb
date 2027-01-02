'use client';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import type { MediaDisplayFile } from '@/types/library';
import type { MediaDimensions } from './viewer/imageTypes';
import { ImageSlides } from './viewer/ImageSlides';
import { LiveButton } from './viewer/LivePhoto';
import { useLivePhoto } from './viewer/useLivePhoto';
import { useImageGestures } from './viewer/useImageGestures';
import { useImageZoom } from './viewer/useImageZoom';
import { useSlideMotion } from './viewer/useSlideMotion';
import { ZoomTools } from './viewer/ZoomTools';

export type { MediaDimensions } from './viewer/imageTypes';

export function RecipientImage({
  file,
  onDimensions,
  controls,
  onNavigate,
  compactTools = false,
  previousFile,
  nextFile,
}: {
  file: MediaDisplayFile;
  onDimensions: (dimensions: MediaDimensions) => void;
  controls: ReactNode;
  onNavigate?: (direction: -1 | 1) => void;
  compactTools?: boolean;
  previousFile?: MediaDisplayFile;
  nextFile?: MediaDisplayFile;
}) {
  const t = useTranslations('shelf');
  const gallery = !!onNavigate && !!(previousFile || nextFile);
  const zoom = useImageZoom({ onDimensions, onNavigate });
  const live = useLivePhoto(file.links.live);
  const slide = useSlideMotion({ gallery, stage: zoom.stage, onNavigate });
  const gestures = useImageGestures({ fileId: file.id, gallery, onNavigate, zoom, slide });
  const { stage, image, dimensions, failed, setFailed, interacting, view, ready } = zoom;
  return (
    <>
      <div
        ref={stage}
        className={`recipient-stage recipient-image-stage${view.scale > 1 ? ' is-zoomed' : ''}`}
        data-interacting={interacting || undefined}
        data-gallery={gallery || undefined}
        role="button"
        tabIndex={0}
        aria-label={t(
          onNavigate
            ? view.scale > 1
              ? 'viewerMobileImageZoomed'
              : 'viewerMobileImage'
            : view.scale > 1
              ? 'viewerFit'
              : 'viewerZoomImage',
        )}
        aria-disabled={!dimensions || failed}
        onKeyDown={zoom.onKeyDown}
        {...gestures}
      >
        <ImageSlides
          file={file}
          previousFile={previousFile}
          nextFile={nextFile}
          gallery={gallery}
          failed={failed}
          image={image}
          live={live}
          track={slide.track}
          view={view}
          swipeOffset={slide.swipeOffset}
          ready={ready}
          setFailed={setFailed}
          finishSwipe={slide.finishSwipe}
        />
        {!dimensions && !failed && (
          <div className="recipient-loading" role="status" aria-label={t('loading')}>
            <LoadingMark size={28} />
          </div>
        )}
      </div>
      <ZoomTools zoom={zoom} compactTools={compactTools} controls={controls}>
        <LiveButton live={live} disabled={failed} />
      </ZoomTools>
    </>
  );
}

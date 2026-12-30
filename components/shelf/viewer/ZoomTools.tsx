'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton, TextButton } from '@/components/ui/ShelfButtons';
import type { ImageZoom } from './useImageZoom';

export function ZoomTools({
  zoom: state,
  compactTools,
  controls,
  children,
}: {
  zoom: ImageZoom;
  compactTools: boolean;
  controls: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations('shelf');
  const { dimensions, failed, view, fit, maxScale, zoom, toggleZoom } = state;
  return (
    <div className="recipient-tools">
      {compactTools && children}
      {compactTools ? (
        <IconButton
          disabled={!dimensions || failed}
          aria-label={t(view.scale > 1 ? 'viewerFit' : 'viewerZoomIn')}
          onClick={() => toggleZoom()}
        >
          {view.scale > 1 ? <ZoomOut size={19} /> : <ZoomIn size={19} />}
        </IconButton>
      ) : (
        <div className="recipient-zoom-tools">
          <IconButton
            aria-label={t('viewerZoomOut')}
            title={t('viewerZoomOut')}
            disabled={!dimensions || failed || view.scale <= 1}
            onClick={() => zoom(view.scale / 1.5)}
          >
            <ZoomOut size={18} />
          </IconButton>
          <TextButton
            className="recipient-fit"
            disabled={!dimensions || failed || (view.scale === 1 && fit === 1)}
            onClick={() => zoom(view.scale === 1 ? 1 / fit : 1)}
          >
            {t(view.scale === 1 ? 'viewerOriginalSize' : 'viewerFit')}
          </TextButton>
          <IconButton
            aria-label={t('viewerZoomIn')}
            title={t('viewerZoomIn')}
            disabled={!dimensions || failed || view.scale >= maxScale}
            onClick={() => zoom(view.scale * 1.5)}
          >
            <ZoomIn size={18} />
          </IconButton>
          {children}
        </div>
      )}
      {controls}
    </div>
  );
}

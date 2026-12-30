'use client';
/* eslint-disable @next/next/no-img-element */
import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import type { MediaDisplayFile } from '@/types/library';
import { FileIcon } from '../FilePreview';
import { LiveClip } from './LivePhoto';
import type { LivePhoto } from './useLivePhoto';

export function ImageSlides({
  file,
  previousFile,
  nextFile,
  gallery,
  failed,
  image,
  live,
  track,
  view,
  swipeOffset,
  ready,
  setFailed,
  finishSwipe,
}: {
  file: MediaDisplayFile;
  previousFile?: MediaDisplayFile;
  nextFile?: MediaDisplayFile;
  gallery: boolean;
  failed: boolean;
  image: RefObject<HTMLImageElement | null>;
  live: LivePhoto;
  track: RefObject<HTMLDivElement | null>;
  view: { scale: number; x: number; y: number };
  swipeOffset: number;
  ready: (element: HTMLImageElement) => void;
  setFailed: (failed: boolean) => void;
  finishSwipe: () => void;
}) {
  const t = useTranslations('shelf');
  // The clip follows the still, zoomed and moved like it.
  const placed = {
    transform: `translate(${view.x + (gallery ? 0 : swipeOffset)}px, ${view.y}px) scale(${view.scale})`,
  };
  function renderImage(slide: MediaDisplayFile, active: boolean) {
    return active && failed ? (
      <div className="download-preview">
        <FileIcon kind="image" />
        <p>{t('previewFallback')}</p>
      </div>
    ) : (
      <>
        <img
          ref={active ? image : undefined}
          data-gallery-current={gallery && active ? 'true' : undefined}
          src={slide.links.preview ?? slide.links.original}
          alt={active ? slide.name : ''}
          draggable={false}
          decoding="async"
          fetchPriority={active ? 'high' : 'low'}
          onLoad={active ? (event) => ready(event.currentTarget) : undefined}
          onError={active ? () => setFailed(true) : undefined}
          style={active ? placed : undefined}
        />
        {active && <LiveClip live={live} style={placed} />}
      </>
    );
  }
  return gallery ? (
    <div
      ref={track}
      className="recipient-gallery-track"
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === 'transform')
          finishSwipe();
      }}
    >
      {[previousFile, file, nextFile].map((slide, index) => {
        if (!slide) return null;
        const direction = index - 1;
        const active = direction === 0;
        return (
          <div
            key={
              index === 0 && previousFile?.id === nextFile?.id ? `${slide.id}:duplicate` : slide.id
            }
            className={`recipient-gallery-slide${active ? '' : ' recipient-gallery-neighbor'}`}
            data-direction={direction}
            aria-hidden={active ? undefined : 'true'}
            style={{
              transform: `translate3d(calc(${direction * 100}% + ${direction * 12}px), 0, 0)`,
            }}
          >
            {slide.kind === 'image' ? (
              renderImage(slide, active)
            ) : slide.kind === 'video' && (slide.links.poster || slide.links.thumbnail) ? (
              <img
                src={(slide.links.poster || slide.links.thumbnail) as string}
                alt=""
                draggable={false}
                decoding="async"
              />
            ) : (
              <FileIcon kind={slide.kind} />
            )}
          </div>
        );
      })}
    </div>
  ) : (
    renderImage(file, true)
  );
}

'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { IconButton } from '@/components/ui/ShelfButtons';
import { useIdle } from '@/lib/hooks/player/useIdle';
import { usePlayerKeys } from '@/lib/hooks/player/usePlayerKeys';
import type { MediaDisplayFile } from '@/types/library';
import { Dialog } from '../Dialog';
import { useViewerKeys } from '../library/useViewerKeys';
import { PlayButton } from '../player/PlayerControls';
import { Slide } from './Slide';
import { useSlides, type SlideSource } from './useSlides';
import { useAwake, useStage } from './useStage';

/** Plays the photos and videos of a list, one after the other, over the whole screen. */
export function Slideshow({ source, onClose }: { source: SlideSource; onClose: () => void }) {
  const t = useTranslations('shelf');
  const stage = useRef<HTMLDivElement>(null);
  const requestClose = useRef<(() => void) | null>(null);
  const close = () => requestClose.current?.();
  const show = useSlides(source, close);
  const { idle, wake } = useIdle();
  useStage(stage, close);
  useAwake(show.playing, show.pause);
  usePlayerKeys(stage, { toggle: show.toggle, seekBy: () => undefined });
  useViewerKeys(true, show.move);
  useEffect(() => {
    // Any key or movement brings the controls back, also when they hold the focus.
    wake();
    const events = ['keydown', 'pointerdown', 'pointermove'] as const;
    events.forEach((event) => document.addEventListener(event, wake));
    return () => events.forEach((event) => document.removeEventListener(event, wake));
  }, [wake]);
  const slides = [show.leaving, show.current, show.next].filter(
    (file, index, all): file is MediaDisplayFile =>
      Boolean(file) && all.findIndex((other) => other?.id === file?.id) === index,
  );
  return (
    <Dialog
      title={t('slideshow')}
      className="slideshow"
      closeRequestRef={requestClose}
      onClose={onClose}
    >
      <div
        ref={stage}
        className="slideshow-stage"
        data-resting={(show.playing && idle) || undefined}
      >
        {slides.map((file) => {
          const active = file.id === show.current?.id;
          return (
            <Slide
              key={file.id}
              file={file}
              active={active}
              visible={active ? show.isReady : file.id === show.leaving?.id && !show.isReady}
              playing={show.playing}
              onReady={(ready) => show.setReady(file.id, ready)}
              onEnd={() => show.move(1)}
              onFail={show.skip}
              onBlocked={show.pause}
            />
          );
        })}
        <div className="media-player slideshow-controls">
          <div className="media-player-bar">
            <IconButton
              aria-label={t('previous')}
              disabled={!show.canGoBack}
              onClick={() => show.move(-1)}
            >
              <ArrowLeft aria-hidden="true" />
            </IconButton>
            <PlayButton
              player={{ playing: show.playing, waiting: show.playing && show.waiting }}
              onToggle={show.toggle}
            />
            <IconButton
              aria-label={t('next')}
              disabled={!show.canGoOn}
              onClick={() => show.move(1)}
            >
              <ArrowRight aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/* eslint-disable @next/next/no-img-element -- Private media requires the viewer's own cookie. */
import { useEffect, useEffectEvent, useRef } from 'react';
import { usePlayback } from '@/lib/hooks/usePlayback';
import type { MediaDisplayFile } from '@/types/library';

type SlideProps = {
  file: MediaDisplayFile;
  /** On screen now. The next slide is already here, unseen, so it is loaded when its turn comes. */
  active: boolean;
  visible: boolean;
  playing: boolean;
  onReady: (ready: boolean) => void;
  onEnd: () => void;
  /** It can't be shown. */
  onFail: () => void;
  /** The browser wants a press before it plays sound. */
  onBlocked: () => void;
};

export function Slide(props: SlideProps) {
  const { file, active, visible, onReady } = props;
  const gone = useEffectEvent(() => onReady(false));
  useEffect(() => () => gone(), []);
  return (
    <div className="slideshow-slide" data-visible={visible || undefined} aria-hidden={!active}>
      {file.kind === 'video' ? <VideoSlide {...props} /> : <PhotoSlide {...props} />}
    </div>
  );
}

/** Reports a failure once the slide is on screen, even when it happened before. */
function useFailure(active: boolean, onFail: () => void) {
  const failed = useRef(false);
  const report = useEffectEvent(onFail);
  useEffect(() => {
    if (active && failed.current) report();
  }, [active]);
  return () => {
    failed.current = true;
    if (active) onFail();
  };
}

function PhotoSlide({ file, active, onReady, onFail }: SlideProps) {
  const image = useRef<HTMLImageElement>(null);
  const fail = useFailure(active, onFail);
  const loaded = useEffectEvent(() => onReady(true));
  useEffect(() => {
    // A cached picture can finish before React listens.
    if (image.current?.complete && image.current.naturalWidth) loaded();
  }, []);
  return (
    <img
      ref={image}
      src={file.links.preview ?? file.links.original}
      alt={file.name}
      draggable={false}
      onLoad={() => onReady(true)}
      onError={fail}
    />
  );
}

function VideoSlide({ file, active, playing, onReady, onEnd, onFail, onBlocked }: SlideProps) {
  const video = useRef<HTMLVideoElement>(null);
  const fail = useFailure(active, onFail);
  const playback = usePlayback(file.links.preview);
  const playable = playback.state === 'playable';
  const pending = playback.state === 'pending';
  const report = useEffectEvent(onFail);
  useEffect(() => {
    // Its playable copy is still being made.
    if (active && pending) report();
  }, [active, pending]);
  const blocked = useEffectEvent(onBlocked);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (!active || !playing) {
      element.pause();
      return;
    }
    element.play()?.catch((error: unknown) => {
      // Moving on while it starts also ends up here, and needs nothing.
      if ((error as { name?: string } | null)?.name === 'NotAllowedError') blocked();
    });
  }, [active, playing, playable]);
  if (!playable) return null;
  return (
    <video
      ref={video}
      src={file.links.preview ?? file.links.original}
      poster={file.links.poster ?? undefined}
      aria-label={file.name}
      preload="auto"
      playsInline
      onLoadedData={() => onReady(true)}
      onEnded={onEnd}
      onError={fail}
    />
  );
}

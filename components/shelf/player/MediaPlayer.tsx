'use client';
import { useRef, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Maximize, Minimize } from 'lucide-react';
import { IconButton } from '@/components/ui/ShelfButtons';
import { useIdle } from '@/lib/hooks/player/useIdle';
import { useMediaPlayer } from '@/lib/hooks/player/useMediaPlayer';
import { usePlayerFullscreen } from '@/lib/hooks/player/usePlayerFullscreen';
import { usePlayerKeys } from '@/lib/hooks/player/usePlayerKeys';
import { PlayButton, PlayerLine } from './PlayerControls';

type PlayerProps<Element extends HTMLMediaElement> = {
  media: RefObject<Element | null>;
  name: string;
  src?: string;
  children: ReactNode;
  onLoadedMetadata: (event: SyntheticEvent<Element>) => void;
  /** Enough has loaded to show or play something. */
  onReady: () => void;
  onError: () => void;
};

export function VideoPlayer({
  media,
  name,
  src,
  poster,
  children,
  onLoadedMetadata,
  onReady,
  onError,
}: PlayerProps<HTMLVideoElement> & { poster?: string }) {
  const t = useTranslations('shelf');
  const root = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const player = useMediaPlayer(media, progress);
  const fullscreen = usePlayerFullscreen(root, media);
  const { idle, wake, rest } = useIdle();
  // On touch, the first tap on a playing video only brings the controls back.
  const revealing = useRef(false);
  const toggle = () => {
    wake();
    player.toggle();
  };
  usePlayerKeys(root, {
    toggle,
    seekBy: (steps) => {
      wake();
      player.seekBy(steps);
    },
  });
  const fullscreenLabel = t(fullscreen.active ? 'viewerExitFullscreen' : 'viewerFullscreen');
  return (
    <div
      ref={root}
      className="media-player media-player-video"
      role="group"
      aria-label={name}
      data-resting={(player.playing && !player.waiting && idle) || undefined}
      onPointerDown={(event) => {
        revealing.current = event.pointerType === 'touch' && player.playing && idle;
        wake();
      }}
      onPointerMove={wake}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') rest();
      }}
    >
      <video
        ref={media}
        preload="metadata"
        playsInline
        poster={poster}
        src={src}
        onClick={() => {
          if (!revealing.current) toggle();
        }}
        onDoubleClick={() => void fullscreen.toggle()}
        {...player.events}
        onLoadedMetadata={(event) => {
          player.events.onLoadedMetadata();
          onLoadedMetadata(event);
        }}
        onLoadedData={onReady}
        onPlaying={() => {
          player.events.onPlaying();
          onReady();
        }}
        onCanPlay={() => {
          player.events.onCanPlay();
          onReady();
        }}
        onError={onError}
      >
        {children}
      </video>
      <div className="media-player-dock">
        <div className="media-player-bar">
          <PlayButton player={player} onToggle={toggle} />
          <PlayerLine player={player} progress={progress} />
          {fullscreen.available && (
            <IconButton
              aria-label={fullscreenLabel}
              title={fullscreenLabel}
              onClick={() => void fullscreen.toggle()}
            >
              {fullscreen.active ? <Minimize /> : <Maximize />}
            </IconButton>
          )}
        </div>
      </div>
      {fullscreen.failed && (
        <p className="media-player-note" role="status">
          {t('viewerFullscreenFailed')}
        </p>
      )}
    </div>
  );
}

export function AudioPlayer({
  media,
  name,
  src,
  loading,
  children,
  onLoadedMetadata,
  onReady,
  onError,
}: PlayerProps<HTMLAudioElement> & { loading: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const player = useMediaPlayer(media, progress);
  usePlayerKeys(root, player);
  return (
    <div ref={root} className="media-player media-player-audio" role="group" aria-label={name}>
      <audio
        ref={media}
        preload="metadata"
        src={src}
        {...player.events}
        onLoadedMetadata={(event) => {
          player.events.onLoadedMetadata();
          onLoadedMetadata(event);
        }}
        onPlaying={() => {
          player.events.onPlaying();
          onReady();
        }}
        onCanPlay={() => {
          player.events.onCanPlay();
          onReady();
        }}
        onError={onError}
      >
        {children}
      </audio>
      <div className="media-player-bar">
        <PlayButton player={player} waiting={loading || player.waiting} onToggle={player.toggle} />
        <div className="media-player-line">
          <PlayerLine player={player} progress={progress} />
        </div>
      </div>
    </div>
  );
}

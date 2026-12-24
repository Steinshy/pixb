'use client';
import { useState, type Ref } from 'react';
import { useTranslations } from 'next-intl';
import { Pause, Play } from 'lucide-react';
import { MediaSlider } from '@/components/ui/MediaSlider';
import { IconButton } from '@/components/ui/ShelfButtons';
import { formatClock } from '@/lib/utils/clock';
import type { useMediaPlayer } from '@/lib/hooks/player/useMediaPlayer';
import { PlayerVolume } from './PlayerVolume';

type Player = ReturnType<typeof useMediaPlayer>;

export function PlayButton({
  player,
  waiting = player.waiting,
  onToggle,
}: {
  player: Pick<Player, 'playing' | 'waiting'>;
  waiting?: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <span className="media-play">
      <IconButton
        aria-label={t(player.playing ? 'playerPause' : 'playerPlay')}
        data-playing={player.playing || undefined}
        onClick={onToggle}
      >
        <Play aria-hidden="true" />
        <Pause aria-hidden="true" />
      </IconButton>
      <span
        className="media-play-waiting"
        data-waiting={waiting || undefined}
        role={waiting ? 'status' : undefined}
        aria-label={waiting ? t('loading') : undefined}
      />
    </span>
  );
}

/** The progress bar, the time and the volume: the same line for videos and music. */
export function PlayerLine({
  player,
  progress,
}: {
  player: Player;
  progress: Ref<HTMLDivElement>;
}) {
  const t = useTranslations('shelf');
  const [showLeft, setShowLeft] = useState(false);
  const { time, duration, loaded, sound } = player;
  const total = formatClock(duration);
  return (
    <>
      <MediaSlider
        ref={progress}
        className="media-progress"
        label={t('playerProgress')}
        value={duration ? time / duration : 0}
        valueText={t('playerPosition', { time: formatClock(time), total })}
        loaded={duration ? Math.min(1, loaded / duration) : 0}
        preview={(value) => formatClock(value * duration)}
        onChange={(value) => player.seek(value * duration)}
        onStep={player.seekBy}
        onHold={player.hold}
        onRelease={player.release}
      />
      <button
        type="button"
        className="media-time"
        title={t('playerTimeLeft')}
        aria-pressed={showLeft}
        onClick={() => setShowLeft(!showLeft)}
      >
        {showLeft ? `-${formatClock(duration - time)}` : formatClock(time)}
        <span className="media-time-total"> / {total}</span>
      </button>
      <PlayerVolume
        level={sound.muted ? 0 : sound.volume}
        onChange={player.setVolume}
        onNudge={player.nudgeVolume}
        onToggle={player.toggleMute}
      />
    </>
  );
}

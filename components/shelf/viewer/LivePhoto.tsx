import type { CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import { CircleDotDashed } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { LivePhoto } from './useLivePhoto';

/** Lies over the still, unseen until it plays. */
export function LiveClip({ live, style }: { live: LivePhoto; style?: CSSProperties }) {
  if (!live.src || !live.ready) return null;
  return (
    <video
      key={live.src}
      ref={live.clip}
      className="live-clip"
      data-playing={live.phase === 'playing' || undefined}
      src={live.src}
      preload="none"
      playsInline
      disablePictureInPicture
      aria-hidden="true"
      tabIndex={-1}
      style={style}
      onPlaying={() => live.setPhase('playing')}
      onEnded={() => live.setPhase('still')}
      onError={() => live.setPhase('failed')}
    />
  );
}

export function LiveButton({ live }: { live: LivePhoto }) {
  const t = useTranslations('shelf');
  if (!live.src) return null;
  const busy = !live.ready || live.phase === 'starting';
  return (
    <div className="live-control">
      <ActionButton
        className="live-button"
        aria-label={t('livePhotoPlay')}
        aria-pressed={live.phase === 'playing'}
        aria-busy={busy || undefined}
        title={live.ready ? undefined : t('playbackPreparing')}
        disabled={!live.ready}
        onClick={live.toggle}
      >
        {busy ? <LoadingMark size={16} /> : <CircleDotDashed size={16} />}
        <span>{t('live')}</span>
      </ActionButton>
      {live.phase === 'failed' && (
        <p className="live-note" role="status">
          {t('livePhotoFailed')}
        </p>
      )}
    </div>
  );
}

'use client';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { MediaSlider } from '@/components/ui/MediaSlider';
import { IconButton } from '@/components/ui/ShelfButtons';

// What one notch of a mouse wheel reports, in each of the units browsers use.
const NOTCH = [100, 3, 1];

export function PlayerVolume({
  level,
  onChange,
  onNudge,
  onToggle,
}: {
  /** What is heard, from 0 to 1: zero while muted. */
  level: number;
  onChange: (volume: number) => void;
  onNudge: (steps: number) => void;
  onToggle: () => void;
}) {
  const t = useTranslations('shelf');
  const format = useFormatter();
  const root = useRef<HTMLDivElement>(null);
  const wheel = useEffectEvent((event: WheelEvent) => {
    // Ctrl and the wheel is the browser's zoom, and a sideways swipe is not a volume change.
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    onNudge(-Math.max(-2, Math.min(2, event.deltaY / NOTCH[event.deltaMode])));
  });
  useEffect(() => {
    // React listens to the wheel passively, which could not stop the page from scrolling.
    const element = root.current;
    element?.addEventListener('wheel', wheel, { passive: false });
    return () => element?.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div className="media-volume" ref={root}>
      <IconButton aria-label={t(level > 0 ? 'playerMute' : 'playerUnmute')} onClick={onToggle}>
        <svg
          viewBox="0 0 24 24"
          data-level={level === 0 ? 'off' : level > 0.5 ? 'high' : 'low'}
          aria-hidden="true"
        >
          <path d="M11 5 6 9H3v6h3l5 4z" />
          <path className="media-volume-near" d="M15 9.5a3.5 3.5 0 0 1 0 5" />
          <path className="media-volume-far" d="M18 7a7.5 7.5 0 0 1 0 10" />
          <path className="media-volume-off" d="m16 9.5 5 5m0-5-5 5" />
        </svg>
      </IconButton>
      <MediaSlider
        className="media-volume-slider"
        label={t('playerVolume')}
        value={level}
        valueText={format.number(level, { style: 'percent' })}
        onChange={onChange}
        onStep={onNudge}
      />
    </div>
  );
}

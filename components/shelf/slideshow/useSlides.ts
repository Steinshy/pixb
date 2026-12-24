import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { MediaDisplayFile } from '@/types/library';

const PHOTO_MS = 5_000;
/** How close to the end of the loaded files the next ones are asked for. */
const LOAD_AHEAD = 3;

/** Files as the page behind the slideshow holds them: loaded a part at a time. */
export type SlideSource = {
  files: MediaDisplayFile[];
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  onLoadMore: () => void;
};

export const isSlide = (file: MediaDisplayFile) => file.kind === 'image' || file.kind === 'video';

/** What a slideshow shows now, and when it moves on. */
export function useSlides(
  { files, hasMore, loading, failed, onLoadMore }: SlideSource,
  onEmpty: () => void,
) {
  const slides = files.filter(isSlide);
  const [shown, setShown] = useState<{ file?: MediaDisplayFile; index: number }>({
    file: slides[0],
    index: 0,
  });
  // The one before stays underneath until the new one can be seen, then fades with it.
  const [leaving, setLeaving] = useState<MediaDisplayFile>();
  const [ready, setReady] = useState<ReadonlySet<string>>(new Set());
  const [playing, setPlaying] = useState(true);
  // The end of the loaded files was reached while there are more.
  const [waiting, setWaiting] = useState(false);
  const direction = useRef<-1 | 1>(1);

  // The page can refresh behind the slideshow: go on from the same file, or from its place.
  const found = slides.findIndex((file) => file.id === shown.file?.id);
  const index = found >= 0 ? found : Math.min(shown.index, Math.max(0, slides.length - 1));
  const current = slides[index];
  const next = slides[index + 1];
  const isReady = Boolean(current && ready.has(current.id));

  function show(target: number) {
    if (target === index) return;
    if (current && isReady) setLeaving(current);
    else if (leaving?.id === slides[target].id) setLeaving(undefined);
    setShown({ file: slides[target], index: target });
  }
  function move(step: -1 | 1) {
    direction.current = step;
    if (step === -1) {
      setWaiting(false);
      if (index > 0) show(index - 1);
    } else if (next) show(index + 1);
    else if (hasMore) {
      setWaiting(true);
      if (!loading) onLoadMore();
    } else setPlaying(false);
  }
  function toggle() {
    // Playing again after the last file starts over.
    if (!playing && !next && !hasMore) show(0);
    setPlaying(!playing);
  }

  const loadMore = useEffectEvent(onLoadMore);
  const left = slides.length - 1 - index;
  useEffect(() => {
    if (hasMore && !loading && !failed && left < LOAD_AHEAD) loadMore();
  }, [hasMore, loading, failed, left]);

  const arrived = useEffectEvent(() => {
    if (next) {
      setWaiting(false);
      show(index + 1);
    } else if (failed || !hasMore) {
      setWaiting(false);
      setPlaying(false);
    }
  });
  const hasNext = Boolean(next);
  useEffect(() => {
    if (waiting && !loading) arrived();
  }, [waiting, loading, hasNext, failed, hasMore]);

  const empty = useEffectEvent(onEmpty);
  const nothing = !slides.length && !loading && (!hasMore || failed);
  useEffect(() => {
    if (nothing) empty();
  }, [nothing]);

  const moveOn = useEffectEvent(() => move(1));
  const timed = playing && !waiting && isReady && current.kind === 'image';
  useEffect(() => {
    if (!timed) return;
    const timer = setTimeout(() => moveOn(), PHOTO_MS);
    return () => clearTimeout(timer);
  }, [timed, current?.id]);

  return {
    current,
    leaving: leaving?.id === current?.id ? undefined : leaving,
    next,
    isReady,
    playing,
    // Something has to load before the slideshow can go on.
    waiting: waiting || !isReady,
    canGoBack: index > 0,
    canGoOn: hasNext || hasMore,
    move,
    toggle,
    pause: () => setPlaying(false),
    /** A file that can't be shown is passed over, in the direction the viewer was going. */
    skip: () => move(direction.current),
    setReady: (id: string, value: boolean) =>
      setReady((previous) => {
        if (previous.has(id) === value) return previous;
        const changed = new Set(previous);
        if (value) changed.add(id);
        else changed.delete(id);
        return changed;
      }),
  };
}

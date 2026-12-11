import { useEffect, useRef, useState, type RefObject } from 'react';

export type SlideMotion = ReturnType<typeof useSlideMotion>;

export function useSlideMotion({
  gallery,
  stage,
  onNavigate,
}: {
  gallery: boolean;
  stage: RefObject<HTMLDivElement | null>;
  onNavigate?: (direction: -1 | 1) => void;
}) {
  const [swipeOffset, setSwipeOffset] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const resetFrame = useRef<number | null>(null);
  const offset = useRef(0);
  const motionPreference = useRef(false);
  const settling = useRef<-1 | 1 | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotion = () => motionPreference.current;
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const update = () => {
      motionPreference.current = media?.matches ?? false;
    };
    update();
    media?.addEventListener('change', update);
    return () => media?.removeEventListener('change', update);
  }, []);
  function paintOffset() {
    frame.current = null;
    track.current?.style.setProperty('--swipe-offset', `${offset.current}px`);
  }
  function moveSlide(value: number, immediate = false) {
    if (!gallery) {
      setSwipeOffset(value);
      return;
    }
    offset.current = value;
    if (immediate) {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      paintOffset();
    } else if (frame.current === null) frame.current = requestAnimationFrame(paintOffset);
  }
  function resetSlide() {
    if (resetFrame.current !== null) cancelAnimationFrame(resetFrame.current);
    track.current?.setAttribute('data-reset', 'true');
    moveSlide(0, true);
    resetFrame.current = requestAnimationFrame(() => {
      track.current?.removeAttribute('data-reset');
      resetFrame.current = null;
    });
  }
  function grabSlide() {
    // Only gallery gestures grab, and the gallery always renders its track.
    const element = track.current as HTMLDivElement;
    // Read the displayed position once when grabbing, rather than the animation's destination.
    const transform = getComputedStyle(element).transform;
    const matrix = /^matrix(3d)?\((.+)\)$/.exec(transform);
    const values = matrix?.[2].split(',').map(Number);
    const visible = values ? values[matrix?.[1] ? 12 : 4] : offset.current;
    clearTimeout(settleTimer.current ?? undefined);
    settleTimer.current = null;
    settling.current = null;
    if (resetFrame.current !== null) cancelAnimationFrame(resetFrame.current);
    resetFrame.current = null;
    stage.current?.setAttribute('data-interacting', 'true');
    element.removeAttribute('data-reset');
    moveSlide(Number.isFinite(visible) ? visible : 0, true);
    return offset.current;
  }
  useEffect(
    () => () => {
      clearTimeout(settleTimer.current ?? undefined);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (resetFrame.current !== null) cancelAnimationFrame(resetFrame.current);
    },
    [],
  );
  function finishSwipe() {
    const direction = settling.current;
    if (direction === null) return;
    settling.current = null;
    // A settling swipe always has its fallback timer.
    clearTimeout(settleTimer.current as ReturnType<typeof setTimeout>);
    settleTimer.current = null;
    onNavigate?.(direction);
  }
  return {
    swipeOffset,
    track,
    settling,
    settleTimer,
    reducedMotion,
    moveSlide,
    resetSlide,
    grabSlide,
    finishSwipe,
  };
}

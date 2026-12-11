import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import type { Point } from './imageTypes';
import type { ImageZoom } from './useImageZoom';
import type { SlideMotion } from './useSlideMotion';

export function useImageGestures({
  fileId,
  gallery,
  onNavigate,
  zoom,
  slide,
}: {
  fileId: string;
  gallery: boolean;
  onNavigate?: (direction: -1 | 1) => void;
  zoom: ImageZoom;
  slide: SlideMotion;
}) {
  const {
    image,
    dimensions,
    setDimensions,
    bounds,
    failed,
    setFailed,
    setInteracting,
    view,
    setView,
    maxScale,
    constrain,
    toggleZoom,
  } = zoom;
  const { settling, settleTimer, reducedMotion, moveSlide, resetSlide, grabSlide, finishSwipe } =
    slide;
  const pointers = useRef(new Map<number, Point>());
  const moved = useRef(false);
  const origin = useRef<Point>({ x: 0, y: 0 });
  const gesture = useRef({ multiple: false, time: 0 });
  const lastTap = useRef({ time: 0, x: 0, y: 0 });
  const lastTouch = useRef(0);
  const grabbedOffset = useRef(0);
  const swipeAxis = useRef<'horizontal' | 'vertical' | null>(null);

  useLayoutEffect(() => {
    pointers.current.clear();
    grabbedOffset.current = 0;
    swipeAxis.current = null;
    settling.current = null;
    clearTimeout(settleTimer.current ?? undefined);
    settleTimer.current = null;
    resetSlide();
    setView({ scale: 1, x: 0, y: 0 });
    setInteracting(false);
    setFailed(false);
    const element = image.current;
    setDimensions(
      element?.complete && element.naturalWidth
        ? { width: element.naturalWidth, height: element.naturalHeight }
        : null,
    );
    // Reset gesture state before painting a new active image, while retaining its DOM node.
  }, [fileId]);

  function move(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, next);
    if (Math.hypot(next.x - origin.current.x, next.y - origin.current.y) > 4) moved.current = true;
    if (other) {
      gesture.current.multiple = true;
      moveSlide(0);
      moved.current = true;
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      if (before < 1) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const anchorX = (previous.x + other.x) / 2 - rect.left - rect.width / 2;
      const anchorY = (previous.y + other.y) / 2 - rect.top - rect.height / 2;
      setView((v) => {
        const scale = Math.max(1, Math.min(maxScale, (v.scale * after) / before));
        const ratio = scale / v.scale;
        return constrain(
          scale,
          anchorX - (anchorX - v.x) * ratio + (next.x - previous.x) / 2,
          anchorY - (anchorY - v.y) * ratio + (next.y - previous.y) / 2,
        );
      });
    } else {
      if (onNavigate && view.scale === 1 && !gesture.current.multiple) {
        const dx = next.x - origin.current.x;
        const dy = next.y - origin.current.y;
        if (swipeAxis.current === null) {
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4)
            swipeAxis.current = 'horizontal';
          else if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.4)
            swipeAxis.current = 'vertical';
        }
        if (swipeAxis.current === 'horizontal') {
          moveSlide(
            reducedMotion()
              ? 0
              : gallery
                ? Math.max(-bounds.width, Math.min(bounds.width, grabbedOffset.current + dx))
                : Math.max(-bounds.width * 0.4, Math.min(bounds.width * 0.4, dx * 0.65)),
          );
        }
      }
      if (view.scale > 1)
        setView((v) => constrain(v.scale, v.x + next.x - previous.x, v.y + next.y - previous.y));
    }
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!dimensions || failed || event.button !== 0) return;
    if (event.pointerType !== 'mouse') lastTouch.current = Date.now();
    if (!pointers.current.size) {
      grabbedOffset.current = gallery && view.scale === 1 ? grabSlide() : 0;
      moved.current = Math.abs(grabbedOffset.current) > 1;
      swipeAxis.current = moved.current ? 'horizontal' : null;
      origin.current = { x: event.clientX, y: event.clientY };
      gesture.current = { multiple: false, time: Date.now() };
    } else {
      gesture.current.multiple = true;
      lastTap.current.time = 0;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setInteracting(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const dx = event.clientX - origin.current.x + (gallery ? grabbedOffset.current : 0);
    const dy = event.clientY - origin.current.y;
    const wasSingle = !gesture.current.multiple && pointers.current.size === 1;
    pointers.current.delete(event.pointerId);
    setInteracting(pointers.current.size > 0);
    moveSlide(0, true);
    if (!onNavigate || !wasSingle) return;
    if (
      view.scale === 1 &&
      swipeAxis.current !== 'vertical' &&
      Math.abs(dx) > 55 &&
      Math.abs(dx) > Math.abs(dy) * 1.4 &&
      (Date.now() - gesture.current.time < 900 || (gallery && Math.abs(dx) > bounds.width * 0.25))
    ) {
      lastTap.current.time = 0;
      const direction = dx < 0 ? 1 : -1;
      if (gallery && !reducedMotion()) {
        settling.current = direction;
        moveSlide(-direction * (bounds.width + 12), true);
        settleTimer.current = setTimeout(finishSwipe, 280);
      } else onNavigate(direction);
    } else if (!moved.current && dimensions && !failed && event.pointerType !== 'mouse') {
      const now = Date.now();
      if (
        now - lastTap.current.time < 300 &&
        Math.hypot(event.clientX - lastTap.current.x, event.clientY - lastTap.current.y) < 24
      ) {
        lastTap.current.time = 0;
        toggleZoom({ x: event.clientX, y: event.clientY });
      } else lastTap.current = { time: now, x: event.clientX, y: event.clientY };
    }
  };
  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    moved.current = true;
    gesture.current.multiple = true;
    lastTap.current.time = 0;
    moveSlide(0, true);
    setInteracting(pointers.current.size > 0);
  };
  const onLostPointerCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(event.pointerId)) {
      gesture.current.multiple = true;
      moveSlide(0, true);
    }
    pointers.current.delete(event.pointerId);
    setInteracting(pointers.current.size > 0);
  };
  const onClick = () => {
    if (!onNavigate && !moved.current && dimensions && !failed) toggleZoom();
  };
  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    // Touch browsers may synthesize dblclick after the pointer-based double tap.
    if (onNavigate && dimensions && !failed && Date.now() - lastTouch.current > 500)
      toggleZoom({ x: event.clientX, y: event.clientY });
  };
  return {
    onPointerDown,
    onPointerMove: move,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
    onClick,
    onDoubleClick,
  };
}

import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { WAVE_WIDTH, createStir, kick, pointAt, splash, stepStir, wavePath } from './liquidSurface';

/** The longest step integrated at once, so a backgrounded tab doesn't lurch on return. */
const MAX_STEP = 0.05;

const toWaveX = (clientX: number, element: Element) => {
  const rect = element.getBoundingClientRect();
  return rect.width ? ((clientX - rect.left) / rect.width) * WAVE_WIDTH : WAVE_WIDTH / 2;
};

/**
 * Drives the always-moving liquid in the "Add files" button. The surface is redrawn each frame
 * straight onto the paths, never through React state. Reduced motion draws one still frame.
 */
export function useLiquidSurface({
  limited,
  level,
  projected: projectedLevel,
  dragging,
}: {
  limited: boolean;
  level: number;
  projected: number;
  dragging: boolean;
}) {
  const front = useRef<SVGPathElement>(null);
  const back = useRef<SVGPathElement>(null);
  const projected = useRef<SVGPathElement>(null);
  const stir = useRef(createStir());
  const previous = useRef<{ level: number; projected: number } | null>(null);

  useEffect(() => {
    stir.current.dragging = dragging;
  }, [dragging]);

  useEffect(() => {
    // Only a change seen while the level is showing sloshes, never the first quota load.
    const last = previous.current;
    previous.current = limited ? { level, projected: projectedLevel } : null;
    if (!last) return;
    const delta = level - last.level || projectedLevel - last.projected;
    kick(stir.current, delta);
  }, [limited, level, projectedLevel]);

  useEffect(() => {
    if (!limited) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let t = Math.random() * 100;
    let last = performance.now();
    const draw = () => {
      const s = stir.current;
      front.current?.setAttribute('d', wavePath(t, 0, s));
      back.current?.setAttribute('d', wavePath(t * 0.8, 2.6, s, 0.8, 0.55));
      projected.current?.setAttribute('d', wavePath(t * 0.9, 4.2, s, 1, 0.7));
    };
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, MAX_STEP);
      last = now;
      t += dt;
      stepStir(stir.current, dt);
      draw();
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (reduced?.matches) {
        // Still water: drop any motion in progress so the frame shows only the level.
        stir.current = Object.assign(createStir(), { dragging: stir.current.dragging });
        draw();
        return;
      }
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    start();
    reduced?.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(frame);
      reduced?.removeEventListener('change', start);
    };
  }, [limited]);

  const handlers = {
    onPointerEnter(event: PointerEvent<HTMLElement>) {
      if (event.pointerType !== 'mouse') return;
      stir.current.hover = true;
      pointAt(stir.current, toWaveX(event.clientX, event.currentTarget), true);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (event.pointerType !== 'mouse') return;
      pointAt(stir.current, toWaveX(event.clientX, event.currentTarget));
    },
    onPointerLeave() {
      stir.current.hover = false;
    },
    onPointerDown(event: PointerEvent<HTMLElement>) {
      splash(stir.current, toWaveX(event.clientX, event.currentTarget));
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.key === 'Enter' || event.key === ' ') splash(stir.current);
    },
    onFocus(event: FocusEvent<HTMLElement>) {
      if (event.currentTarget.matches(':focus-visible')) stir.current.focus = true;
    },
    onBlur() {
      stir.current.focus = false;
    },
  };

  return { front, back, projected, handlers };
}

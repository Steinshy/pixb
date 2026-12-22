'use client';
import clsx from 'clsx';
import { useState, type CSSProperties, type PointerEvent, type Ref } from 'react';

const STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  Home: -Infinity,
  End: Infinity,
};

/** A thin line to drag, for playback and volume. Values run from 0 to 1. */
export function MediaSlider({
  ref,
  className,
  label,
  value,
  valueText,
  loaded = 0,
  preview,
  onChange,
  onStep,
  onHold,
  onRelease,
}: {
  ref?: Ref<HTMLDivElement>;
  className?: string;
  label: string;
  value: number;
  valueText: string;
  loaded?: number;
  /** Names the spot under the pointer; without it the label follows the value. */
  preview?: (value: number) => string;
  onChange: (value: number) => void;
  /** Arrow keys send 1 or -1, Home and End send -Infinity and Infinity. */
  onStep: (steps: number) => void;
  onHold?: () => void;
  onRelease?: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [pointer, setPointer] = useState<number | null>(null);
  const spot = preview ? (pointer ?? value) : value;
  const at = (event: PointerEvent<HTMLDivElement>) => {
    const line = (event.currentTarget.firstElementChild as HTMLElement).getBoundingClientRect();
    return line.width ? Math.max(0, Math.min(1, (event.clientX - line.left) / line.width)) : 0;
  };
  return (
    <div
      ref={ref}
      className={clsx('media-slider', className)}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={valueText}
      data-dragging={dragging || undefined}
      style={{ '--value': value, '--loaded': loaded } as CSSProperties}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        onHold?.();
        setPointer(at(event));
        onChange(at(event));
      }}
      onPointerMove={(event) => {
        setPointer(at(event));
        if (dragging) onChange(at(event));
      }}
      onLostPointerCapture={() => {
        setDragging(false);
        onRelease?.();
      }}
      onKeyDown={(event) => {
        const steps = STEPS[event.key];
        if (!steps || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        setPointer(null);
        onStep(steps);
      }}
      onFocus={() => setPointer(null)}
    >
      <span className="media-slider-line">
        <span className="media-slider-loaded" />
        <span className="media-slider-fill" />
        <span className="media-slider-knob" />
        <span
          className="media-slider-label"
          aria-hidden="true"
          style={{ '--spot': spot } as CSSProperties}
        >
          {preview ? preview(spot) : valueText}
        </span>
      </span>
    </div>
  );
}

import { useRef, type ReactNode } from 'react';
import { useTextStart } from '@/lib/hooks/useTextStart';

/** A text file's first lines on a sheet of paper, or `fallback` when there is nothing to read. */
export function TextPage({ src, fallback }: { src: string; fallback: ReactNode }) {
  const page = useRef<HTMLSpanElement>(null);
  const text = useTextStart(src, page);
  if (text === '') return fallback;
  return (
    <span className="first-page" ref={page} aria-hidden="true">
      <span className="first-page-sheet first-page-text">{text && <span>{text}</span>}</span>
    </span>
  );
}

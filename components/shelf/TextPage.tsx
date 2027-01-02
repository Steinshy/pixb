import { useRef, type ReactNode } from 'react';
import { useTextStart } from '@/lib/hooks/useTextStart';

/** A text file's first lines on a sheet of paper, or `fallback` when there is nothing to read. */
export function TextPage({
  src,
  start,
  fallback,
}: {
  src: string;
  /** The first lines, when the page already brought them. */
  start?: string;
  fallback: ReactNode;
}) {
  const page = useRef<HTMLSpanElement>(null);
  const text = useTextStart(src, page, start);
  if (text === '') return fallback;
  return (
    <span className="first-page" ref={page} aria-hidden="true">
      <span className="first-page-sheet first-page-text">{text && <span>{text}</span>}</span>
    </span>
  );
}

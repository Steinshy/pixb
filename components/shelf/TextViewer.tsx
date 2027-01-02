'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { useTextFile, type TextPiece } from '@/lib/hooks/useTextFile';
import type { TextFormat } from '@/lib/utils/mimeTypes';
import { CodeColors } from './CodeColors';
import { LoadError } from './LoadError';
import { JsonSections } from './viewer/JsonSections';
import { MarkdownText } from './viewer/MarkdownText';

function Piece({ piece, format }: { piece: TextPiece; format: TextFormat }) {
  if (typeof piece !== 'string') return <MarkdownText blocks={piece} />;
  if (format === 'json') return <JsonSections text={piece} />;
  return format === 'xml' ? <CodeColors language="xml">{piece}</CodeColors> : piece;
}

/** A text file to read, however long: the next lines load as the end of the known ones comes near. */
export function TextViewer({
  src,
  name,
  format,
  onReady,
  onError,
}: {
  src: string;
  name: string;
  format: TextFormat;
  onReady: () => void;
  /** Nothing of the file can be shown. */
  onError: () => void;
}) {
  const t = useTranslations('shelf');
  const page = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const { pieces, status, readMore } = useTextFile(src, format);
  const started = pieces.length > 0;
  const unreadable = !started && status === 'failed';
  useEffect(() => {
    if (started) onReady();
    else if (unreadable) onError();
  }, [started, unreadable, onReady, onError]);
  useEffect(() => {
    if (status !== 'more' || !end.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        readMore();
      },
      { root: page.current, rootMargin: '1500px' },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [status, readMore]);
  return (
    <div
      className="text-preview"
      data-format={format}
      ref={page}
      tabIndex={0}
      role="region"
      aria-label={name}
    >
      {/* Pieces are only ever added at the end. */}
      {pieces.map((piece, index) => (
        <div className="text-preview-piece" key={index}>
          <Piece piece={piece} format={format} />
        </div>
      ))}
      {started && status !== 'end' && (
        <div className="text-preview-end" ref={end}>
          {status !== 'failed' && <LoadingMark size={22} />}
          <LoadError message={status === 'failed' ? t('requestFailed') : ''} onRetry={readMore} />
        </div>
      )}
    </div>
  );
}

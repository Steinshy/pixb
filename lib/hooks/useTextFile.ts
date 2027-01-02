import { useCallback, useEffect, useRef, useState } from 'react';
import type { Token } from 'marked';
import { jsonLines } from '@/lib/utils/jsonLines';
import type { TextFormat } from '@/lib/utils/mimeTypes';
import { textFileReader } from '@/lib/utils/textFile';

/** Some whole lines of a file; for Markdown, its next headings, paragraphs, lists and so on. */
export type TextPiece = string | Token[];
/** `more`: waiting to be asked for the next piece. `failed`: asking again retries the same one. */
type TextFileStatus = 'loading' | 'more' | 'end' | 'failed';

async function pieceMaker(format: TextFormat): Promise<(text: string, last: boolean) => TextPiece> {
  if (format === 'json') return jsonLines();
  // Loaded only once a Markdown file is opened.
  if (format === 'markdown') return (await import('@/lib/utils/markdownBlocks')).markdownBlocks();
  return (text) => text;
}

/** A text file's first piece, then one more each time `readMore` is called. */
export function useTextFile(url: string, format: TextFormat) {
  const [pieces, setPieces] = useState<TextPiece[]>([]);
  const [status, setStatus] = useState<TextFileStatus>('loading');
  const read = useRef<() => Promise<void>>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    const nextText = textFileReader(url, controller.signal);
    let makePiece: Awaited<ReturnType<typeof pieceMaker>> | undefined;
    read.current = async () => {
      try {
        makePiece ??= await pieceMaker(format);
        const { text, last } = await nextText();
        if (controller.signal.aborted) return;
        const piece = makePiece(text, last);
        setPieces((known) => [...known, piece]);
        setStatus(last ? 'end' : 'more');
      } catch {
        if (!controller.signal.aborted) setStatus('failed');
      }
    };
    void read.current();
    return () => controller.abort();
  }, [url, format]);
  const readMore = useCallback(() => {
    setStatus('loading');
    void read.current?.();
  }, []);
  return { pieces, status, readMore };
}

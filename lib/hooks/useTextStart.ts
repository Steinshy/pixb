import { useEffect, useState, type RefObject } from 'react';

const BYTES = 1024;
const LINES = 16;
const LINE_LENGTH = 60;

/** The first lines of a text file, or '' when it has nothing readable to show. */
export async function readTextStart(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { headers: { Range: `bytes=0-${BYTES - 1}` }, signal });
  // Anything but a partial answer would be an error, or the whole file.
  if (response.status !== 206) {
    await response.body?.cancel();
    return '';
  }
  // `stream` leaves out a letter the cut went through instead of calling it broken.
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await response.arrayBuffer(), {
    stream: true,
  });
  if (text.includes('\0')) return '';
  return text
    .trimStart()
    .split(/\r\n?|\n/, LINES)
    .map((line) => line.slice(0, LINE_LENGTH))
    .join('\n')
    .trimEnd();
}

/** Reads the start of a file once `target` comes near the screen; null until it is known. */
export function useTextStart(url: string, target: RefObject<Element | null>): string | null {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const read = () =>
      readTextStart(url, controller.signal)
        .catch(() => '')
        .then((start) => {
          if (!controller.signal.aborted) setText(start);
        });
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        void read();
      },
      { rootMargin: '300px' },
    );
    if (target.current) observer.observe(target.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [url, target]);
  return text;
}

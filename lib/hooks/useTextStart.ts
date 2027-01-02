import { useEffect, useState, type RefObject } from 'react';
import { firstLines, readBytes, TEXT_START_BYTES } from '@/lib/utils/textFile';

/** The first lines of a text file, or '' when it has nothing readable to show. */
async function readTextStart(url: string, signal: AbortSignal): Promise<string> {
  const start = await readBytes(url, 0, TEXT_START_BYTES, signal);
  return start ? firstLines(start.bytes) : '';
}

/**
 * Reads the start of a file once `target` comes near the screen; null until it is known. A `given`
 * start is kept, also when a refresh of the list no longer brings it.
 */
export function useTextStart(
  url: string,
  target: RefObject<Element | null>,
  given?: string,
): string | null {
  const [text, setText] = useState(given ?? null);
  const known = text !== null;
  useEffect(() => {
    if (known) return;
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
  }, [url, target, known]);
  return text;
}

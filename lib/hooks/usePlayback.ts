'use client';
import { useEffect, useState } from 'react';

// A video's preview URL serves its playable copy once made, else the original. While the copy is
// being made, the response says so (X-PixB-Playback: pending) and the viewer waits for it.
export type Playback =
  { state: 'checking' } | { state: 'pending'; progress: number | null } | { state: 'playable' };

const POLL_MS = 3_000;

/** Whether the video at `src` can play now; `src` null means there is nothing to wait for. */
export function usePlayback(src: string | null): Playback {
  const [known, setKnown] = useState<{ src: string; playback: Playback } | null>(null);
  useEffect(() => {
    if (!src) return;
    const setPlayback = (playback: Playback) => setKnown({ src, playback });
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waiting = false;
    const check = async () => {
      try {
        const response = await fetch(src, {
          method: 'HEAD',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (response.ok && response.headers.get('X-PixB-Playback') === 'pending') {
          const progress = response.headers.get('X-PixB-Playback-Progress');
          waiting = true;
          setPlayback({ state: 'pending', progress: progress === null ? null : Number(progress) });
          timer = setTimeout(check, POLL_MS);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        // A failed check while waiting is retried; before that, the video just tries to play.
        if (waiting) {
          timer = setTimeout(check, POLL_MS);
          return;
        }
      }
      setPlayback({ state: 'playable' });
    };
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [src]);
  if (!src) return { state: 'playable' };
  // What was found out about another video says nothing about this one.
  return known?.src === src ? known.playback : { state: 'checking' };
}

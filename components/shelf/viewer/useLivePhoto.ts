import { useRef, useState } from 'react';
import { usePlayback } from '@/lib/hooks/usePlayback';
import { readPlayerSound } from '@/lib/utils/playerSound';

export type LivePhoto = ReturnType<typeof useLivePhoto>;

/** Plays the clip of a Live Photo once over its still, with sound, when asked. */
export function useLivePhoto(src: string | null) {
  const clip = useRef<HTMLVideoElement>(null);
  const ready = usePlayback(src).state === 'playable';
  type Phase = 'still' | 'starting' | 'playing' | 'failed';
  const [current, setCurrent] = useState<{ src: string | null; phase: Phase }>({
    src,
    phase: 'still',
  });
  // The viewer stays open from one photo to the next; each one starts still.
  const phase = current.src === src ? current.phase : 'still';
  const setPhase = (next: Phase) => setCurrent({ src, phase: next });

  function toggle() {
    // The button only works while the clip is on the page.
    const video = clip.current!;
    if (phase === 'starting' || phase === 'playing') {
      video.pause();
      setPhase('still');
      return;
    }
    // The volume chosen in the player holds here too.
    const sound = readPlayerSound();
    if (sound) {
      video.volume = sound.volume;
      video.muted = sound.muted;
    }
    if (video.error) video.load();
    video.currentTime = 0;
    setPhase('starting');
    Promise.resolve(video.play()).catch((error: unknown) => {
      // Stopping before it started is no failure, and neither is moving on to another photo.
      if (clip.current === video && (error as Error | null)?.name !== 'AbortError')
        setPhase('failed');
    });
  }
  return { src, clip, ready, phase, setPhase, toggle };
}

import { useEffect, useEffectEvent, type RefObject } from 'react';

/** Fills the screen where the browser can, and calls back when the person leaves fullscreen. */
export function useStage(stage: RefObject<HTMLElement | null>, onLeave: () => void) {
  const leave = useEffectEvent(onLeave);
  useEffect(() => {
    const surface = stage.current?.closest<HTMLElement>('.modal-backdrop');
    if (!surface?.requestFullscreen) return;
    let entered = false;
    const changed = () => {
      if (document.fullscreenElement === surface) entered = true;
      else if (entered) leave();
    };
    document.addEventListener('fullscreenchange', changed);
    // Refused or not offered, as on iPhones: the slideshow still covers the page.
    surface.requestFullscreen().catch(() => undefined);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      if (document.fullscreenElement === surface) document.exitFullscreen().catch(() => undefined);
    };
  }, [stage]);
}

/** Keeps the screen on while pictures play, and pauses when the page is put away. */
export function useAwake(playing: boolean, onHidden: () => void) {
  const hidden = useEffectEvent(onHidden);
  useEffect(() => {
    if (!playing) return;
    let done = false;
    let lock: WakeLockSentinel | undefined;
    const release = () => void lock?.release().catch(() => undefined);
    // Only offered on secure addresses; without it the screen follows its own settings.
    navigator.wakeLock
      ?.request('screen')
      .then((granted) => {
        lock = granted;
        if (done) release();
      })
      .catch(() => undefined);
    const changed = () => {
      if (document.hidden) hidden();
    };
    document.addEventListener('visibilitychange', changed);
    return () => {
      done = true;
      release();
      document.removeEventListener('visibilitychange', changed);
    };
  }, [playing]);
}

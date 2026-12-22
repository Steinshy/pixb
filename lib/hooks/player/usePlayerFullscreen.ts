'use client';
import { useEffect, useState, type RefObject } from 'react';

// iPhones only offer fullscreen on the video itself, with Apple's own controls.
type PhoneVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export function usePlayerFullscreen(
  root: RefObject<HTMLElement | null>,
  video: RefObject<HTMLVideoElement | null>,
) {
  const [available, setAvailable] = useState(false);
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const phone = video.current as PhoneVideo | null;
    setAvailable(
      Boolean(
        (document.fullscreenEnabled && root.current?.requestFullscreen) ||
        phone?.webkitEnterFullscreen,
      ),
    );
    const change = () => setActive(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, [root, video]);
  async function toggle() {
    if (!available) return;
    setFailed(false);
    try {
      if (document.fullscreenElement === root.current) await document.exitFullscreen();
      else if (document.fullscreenEnabled) await root.current?.requestFullscreen();
      else (video.current as PhoneVideo | null)?.webkitEnterFullscreen?.();
    } catch {
      setFailed(true);
    }
  }
  return { available, active, failed, toggle };
}

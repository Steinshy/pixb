'use client';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { readPlayerSound, savePlayerSound, type PlayerSound } from '@/lib/utils/playerSound';

const SEEK_SECONDS = 5;
const VOLUME_STEP = 0.05;
const clamp = (value: number, max = 1) => Math.max(0, Math.min(max, value));
const lengthOf = (media: HTMLMediaElement) =>
  Number.isFinite(media.duration) ? media.duration : 0;

/** How far playback can run from the current spot without loading more. */
function loadedUntil({ buffered, currentTime }: HTMLMediaElement) {
  for (let i = 0; i < buffered.length; i++)
    if (buffered.start(i) <= currentTime + 0.1 && buffered.end(i) >= currentTime)
      return buffered.end(i);
  return 0;
}

/** Reads and drives the browser's own playback; `progress` is moved every frame while it plays. */
export function useMediaPlayer(
  media: RefObject<HTMLMediaElement | null>,
  progress: RefObject<HTMLElement | null>,
) {
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [sound, setSound] = useState<PlayerSound>({ volume: 1, muted: false });
  // Playback pauses while the progress bar is dragged, then picks up only if it was running.
  const held = useRef(false);

  const sync = useCallback(() => {
    if (!media.current) return;
    setTime(media.current.currentTime);
    setDuration(lengthOf(media.current));
    setLoaded(loadedUntil(media.current));
  }, [media]);

  useEffect(() => {
    const saved = readPlayerSound();
    if (media.current && saved) {
      media.current.volume = saved.volume;
      media.current.muted = saved.muted;
    }
    // Metadata can arrive before React attaches its handlers.
    sync();
  }, [media, sync]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const follow = () => {
      const element = media.current;
      const total = element ? lengthOf(element) : 0;
      if (element && total)
        progress.current?.style.setProperty('--value', String(element.currentTime / total));
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [playing, media, progress]);

  function play() {
    // A refused or interrupted start leaves the player paused; an unplayable file raises `error`.
    Promise.resolve(media.current?.play()).catch(() => {});
  }
  function toggle() {
    if (media.current?.paused) play();
    else media.current?.pause();
  }
  function seek(seconds: number) {
    if (!media.current || !lengthOf(media.current)) return;
    media.current.currentTime = clamp(seconds, lengthOf(media.current));
    setTime(media.current.currentTime);
  }
  function seekBy(steps: number) {
    if (media.current) seek(media.current.currentTime + steps * SEEK_SECONDS);
  }
  function hold() {
    if (!media.current) return;
    held.current = !media.current.paused;
    media.current.pause();
  }
  function release() {
    if (!held.current || !media.current) return;
    held.current = false;
    if (media.current.currentTime < lengthOf(media.current)) play();
    else setPlaying(false);
  }
  function setVolume(volume: number) {
    if (!media.current) return;
    media.current.volume = clamp(volume);
    media.current.muted = false;
  }
  /** Steps start from the level shown: a muted player rises from zero, and turned down stays muted. */
  function nudgeVolume(steps: number) {
    if (!media.current || (media.current.muted && steps < 0)) return;
    setVolume((media.current.muted ? 0 : media.current.volume) + steps * VOLUME_STEP);
  }
  function toggleMute() {
    if (!media.current) return;
    // Sound turned all the way down has no level to return to.
    if (!media.current.muted && media.current.volume === 0) setVolume(0.5);
    else media.current.muted = !media.current.muted;
  }

  return {
    playing,
    waiting,
    time,
    duration,
    loaded,
    sound,
    toggle,
    seek,
    seekBy,
    hold,
    release,
    setVolume,
    nudgeVolume,
    toggleMute,
    events: {
      onPlay: () => setPlaying(true),
      onPause: () => {
        if (held.current) return;
        setPlaying(false);
        setWaiting(false);
      },
      onWaiting: () => setWaiting(true),
      onPlaying: () => setWaiting(false),
      onCanPlay: () => setWaiting(false),
      onLoadedMetadata: sync,
      onDurationChange: sync,
      onTimeUpdate: sync,
      onSeeked: sync,
      onProgress: sync,
      onVolumeChange: () => {
        if (!media.current) return;
        const next = { volume: media.current.volume, muted: media.current.muted };
        setSound(next);
        savePlayerSound(next);
      },
    },
  };
}

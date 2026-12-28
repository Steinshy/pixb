// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useMediaPlayer } from '@/lib/hooks/player/useMediaPlayer';
import { usePlayback } from '@/lib/hooks/usePlayback';
import { useTextStart } from '@/lib/hooks/useTextStart';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('leaves a player whose media is not on the page untouched', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const line = document.createElement('div');
  const { result } = renderHook(() => useMediaPlayer({ current: null }, { current: line }));
  act(() => {
    const player = result.current;
    player.toggle();
    player.seek(3);
    player.seekBy(1);
    player.hold();
    player.release();
    player.setVolume(0.2);
    player.nudgeVolume(1);
    player.toggleMute();
    player.events.onVolumeChange();
    player.events.onPlay();
  });
  act(() => frames.at(-1)!(0));
  expect(line.style.getPropertyValue('--value')).toBe('');
  expect(result.current).toMatchObject({
    playing: true,
    time: 0,
    duration: 0,
    sound: { volume: 1, muted: false },
  });
});

it('stops asking about a video once it is closed', async () => {
  const request = vi.fn(
    (_url: string, { signal }: RequestInit) =>
      new Promise<Response>((_, reject) =>
        signal!.addEventListener('abort', () => reject(signal!.reason as Error)),
      ),
  );
  vi.stubGlobal('fetch', request);
  const { result, unmount } = renderHook(() => usePlayback('/preview/1'));
  const before = result.current;
  unmount();
  await new Promise((resolve) => setTimeout(resolve));
  expect(result.current).toBe(before);
  expect(request).toHaveBeenCalledOnce();
});

it('reads no text for a tile that is not on the page', () => {
  const request = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal('fetch', request);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = observe;
      disconnect() {}
    },
  );
  const { result } = renderHook(() => useTextStart('/raw/1', { current: null }));
  expect(result.current).toBeNull();
  expect(observe).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

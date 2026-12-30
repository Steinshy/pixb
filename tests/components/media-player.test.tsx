// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { FilePreview } from '@/components/shelf/FilePreview';
import type { MediaDisplayFile } from '@/types/library';

const SOUND = 'pixb-player-sound';
const base = {
  id: '1',
  size: '100',
  createdAt: '2026-01-01',
  links: {
    live: null,
    original: '/raw/1',
    download: '/dl/1',
    thumbnail: null,
    poster: null,
    preview: null,
  },
};
const clip: MediaDisplayFile = { ...base, name: 'Turtle.mp4', kind: 'video', mime: 'video/mp4' };
const song: MediaDisplayFile = { ...base, name: 'Aria.ogg', kind: 'audio', mime: 'audio/ogg' };

/** A media element that plays, pauses, seeks and changes volume the way browsers report it. */
type Fake = { paused: boolean; time: number; volume: number; muted: boolean };
const fakes = new WeakMap<HTMLMediaElement, Fake>();
let duration = 100;
let ranges: [number, number][] = [];
const play = vi.fn();
function fake(media: HTMLMediaElement) {
  if (!fakes.has(media)) fakes.set(media, { paused: true, time: 0, volume: 1, muted: false });
  return fakes.get(media)!;
}
const tell = (media: HTMLMediaElement, name: string) => media.dispatchEvent(new Event(name));
const sound = <K extends 'volume' | 'muted'>(key: K) => ({
  configurable: true,
  get(this: HTMLMediaElement) {
    return fake(this)[key];
  },
  set(this: HTMLMediaElement, value: Fake[K]) {
    fake(this)[key] = value;
    tell(this, 'volumechange');
  },
});
const own = ['paused', 'currentTime', 'volume', 'muted', 'duration', 'buffered', 'play', 'pause'];
const original = own.map((key) => [
  key,
  Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, key)!,
]) as [string, PropertyDescriptor][];

beforeEach(() => {
  duration = 100;
  ranges = [];
  localStorage.clear();
  play.mockReset().mockImplementation(function (this: HTMLMediaElement) {
    fake(this).paused = false;
    tell(this, 'play');
    tell(this, 'playing');
    return Promise.resolve();
  });
  Object.defineProperties(HTMLMediaElement.prototype, {
    paused: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return fake(this).paused;
      },
    },
    currentTime: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return fake(this).time;
      },
      set(this: HTMLMediaElement, value: number) {
        fake(this).time = value;
      },
    },
    volume: sound('volume'),
    muted: sound('muted'),
    duration: { configurable: true, get: () => duration },
    buffered: {
      configurable: true,
      get: () => ({
        length: ranges.length,
        start: (i: number) => ranges[i][0],
        end: (i: number) => ranges[i][1],
      }),
    },
    play: { configurable: true, value: play },
    pause: {
      configurable: true,
      value(this: HTMLMediaElement) {
        if (fake(this).paused) return;
        fake(this).paused = true;
        tell(this, 'pause');
      },
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 200,
  } as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const [key, descriptor] of original)
    Object.defineProperty(HTMLMediaElement.prototype, key, descriptor);
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'])
    Reflect.deleteProperty(document, key);
  for (const key of ['requestFullscreen', 'setPointerCapture'])
    Reflect.deleteProperty(HTMLElement.prototype, key);
});

function show(
  file = clip,
  {
    locale = 'en',
    around,
  }: { locale?: 'en' | 'fr'; around?: (player: React.ReactNode) => React.ReactNode } = {},
) {
  const preview = <FilePreview file={file} />;
  const view = render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : fr}>
      {around ? around(preview) : preview}
    </NextIntlClientProvider>,
  );
  const media = view.container.querySelector<HTMLMediaElement>('video,audio')!;
  fireEvent.loadedMetadata(media);
  fireEvent.canPlay(media);
  return { ...view, media };
}
const progress = () => screen.getByRole('slider', { name: 'Progress' });
const volume = () => screen.getByRole('slider', { name: 'Volume' });
const space = (target: Element = document.body) => fireEvent.keyDown(target, { key: ' ' });

it.each([clip, song])('plays and pauses $name with one button that says what it does', (file) => {
  const { media } = show(file);
  expect(media).not.toHaveAttribute('controls');
  expect(screen.getByRole('group', { name: file.name })).toContainElement(media);
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  expect(media.paused).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(media.paused).toBe(true);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
});

it('speaks French', () => {
  show(clip, { locale: 'fr' });
  expect(screen.getByRole('button', { name: 'Lire' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Couper le son' })).toBeInTheDocument();
  expect(screen.getByRole('slider', { name: 'Volume' })).toHaveAttribute(
    'aria-valuetext',
    expect.stringMatching(/^100\s%$/),
  );
  expect(screen.getByRole('slider', { name: 'Progression' })).toHaveAttribute(
    'aria-valuetext',
    '0:00 sur 1:40',
  );
});

it('stays paused when the browser refuses to start', async () => {
  play.mockReset().mockRejectedValue(new DOMException('no', 'NotAllowedError'));
  show();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Play' })));
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
});

it('pauses while the progress is dragged and resumes only if it was playing', () => {
  const { media } = show();
  // Paused before the drag: stays paused after it.
  fireEvent.pointerDown(progress(), { clientX: 50, button: 0, pointerId: 1 });
  fireEvent.pointerMove(progress(), { clientX: 100, pointerId: 1 });
  expect(media.currentTime).toBe(50);
  fireEvent.lostPointerCapture(progress());
  expect(media.paused).toBe(true);
  expect(play).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  fireEvent.pointerDown(progress(), { clientX: 20, button: 0, pointerId: 1 });
  expect(media.paused).toBe(true);
  // The button keeps its state: the pause belongs to the drag.
  expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  fireEvent.pointerMove(progress(), { clientX: 150, pointerId: 1 });
  fireEvent.lostPointerCapture(progress());
  expect(media.currentTime).toBe(75);
  expect(media.paused).toBe(false);

  // Dropped on the very end, there is nothing left to resume.
  fireEvent.pointerDown(progress(), { clientX: 400, button: 0, pointerId: 1 });
  fireEvent.lostPointerCapture(progress());
  expect(media.currentTime).toBe(100);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  // Hovering or pressing another mouse button never seeks.
  fireEvent.pointerMove(progress(), { clientX: 10, pointerId: 1 });
  fireEvent.pointerDown(progress(), { clientX: 10, button: 2, pointerId: 1 });
  expect(media.currentTime).toBe(100);
});

it('starts from the beginning while the progress has no width yet', () => {
  const { media } = show();
  media.currentTime = 40;
  const line = progress().firstElementChild as HTMLElement;
  vi.spyOn(line, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 0 } as DOMRect);
  fireEvent.pointerDown(progress(), { clientX: 50, button: 0, pointerId: 1 });
  expect(media.currentTime).toBe(0);
});

it('names the spot under the pointer, and the current one for the keyboard', () => {
  const { media } = show();
  const label = () => progress().querySelector('.media-slider-label');
  fireEvent.pointerMove(progress(), { clientX: 100 });
  expect(label()).toHaveTextContent('0:50');
  expect(media.currentTime).toBe(0);
  fireEvent.focus(progress());
  expect(label()).toHaveTextContent('0:00');
  fireEvent.keyDown(progress(), { key: 'ArrowRight' });
  expect(media.currentTime).toBe(5);
  expect(label()).toHaveTextContent('0:05');
  expect(progress()).toHaveAttribute('aria-valuetext', '0:05 of 1:40');
  fireEvent.keyDown(progress(), { key: 'End' });
  expect(media.currentTime).toBe(100);
  fireEvent.keyDown(progress(), { key: 'Home' });
  expect(media.currentTime).toBe(0);
  // The browser keeps its own shortcuts, and other keys do nothing.
  fireEvent.keyDown(progress(), { key: 'ArrowRight', altKey: true });
  fireEvent.keyDown(progress(), { key: 'a' });
  expect(media.currentTime).toBe(0);
});

it('does not seek before it knows how long the file is', () => {
  duration = NaN;
  const { media } = show();
  fireEvent.keyDown(progress(), { key: 'End' });
  fireEvent.pointerDown(progress(), { clientX: 100, button: 0, pointerId: 1 });
  expect(media.currentTime).toBe(0);
  expect(progress()).toHaveAttribute('aria-valuetext', '0:00 of 0:00');
});

it('shows what has loaded from the current spot on', () => {
  ranges = [
    [0, 10],
    [40, 60],
  ];
  const { media } = show();
  expect(progress().style.getPropertyValue('--loaded')).toBe('0.1');
  media.currentTime = 45;
  fireEvent.progress(media);
  expect(progress().style.getPropertyValue('--loaded')).toBe('0.6');
  media.currentTime = 20;
  fireEvent.timeUpdate(media);
  expect(progress().style.getPropertyValue('--loaded')).toBe('0');
});

it('says it is loading when playback runs dry, and stops saying so', () => {
  const { media } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  fireEvent.waiting(media);
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.playing(media);
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.waiting(media);
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(screen.queryByRole('status')).toBeNull();
});

it('moves the progress every frame while playing', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  const cancel = vi.fn();
  vi.stubGlobal('cancelAnimationFrame', cancel);
  const { media } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  media.currentTime = 30;
  frames.at(-1)!(0);
  expect(progress().style.getPropertyValue('--value')).toBe('0.3');
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(cancel).toHaveBeenCalledWith(frames.length);
});

it('switches between the time played and the time left', () => {
  const { media } = show();
  media.currentTime = 30;
  fireEvent.timeUpdate(media);
  const time = screen.getByRole('button', { name: /^0:30/ });
  expect(time).toHaveTextContent('0:30 / 1:40');
  expect(time).toHaveAttribute('title', 'Show time left');
  fireEvent.click(time);
  expect(time).toHaveTextContent('-1:10 / 1:40');
  expect(time).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(time);
  expect(time).toHaveTextContent('0:30 / 1:40');
});

it('changes the volume by dragging, keys and mute, and remembers it for the next file', () => {
  const { media, unmount } = show();
  fireEvent.pointerDown(volume(), { clientX: 80, button: 0, pointerId: 1 });
  fireEvent.lostPointerCapture(volume());
  expect(media.volume).toBe(0.4);
  expect(volume()).toHaveAttribute('aria-valuetext', '40%');
  fireEvent.keyDown(volume(), { key: 'ArrowDown' });
  expect(media.volume).toBeCloseTo(0.35);
  fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
  expect(media.muted).toBe(true);
  expect(volume()).toHaveAttribute('aria-valuetext', '0%');
  unmount();

  const next = show(song).media;
  expect(next.volume).toBeCloseTo(0.35);
  expect(next.muted).toBe(true);
  // Turned down while muted: still muted. Turned up: rises from silence, not from the old level.
  fireEvent.keyDown(volume(), { key: 'ArrowDown' });
  expect(next.muted).toBe(true);
  fireEvent.keyDown(volume(), { key: 'ArrowUp' });
  expect(next.muted).toBe(false);
  expect(next.volume).toBeCloseTo(0.05);
  // Silence reached with the slider still has a way back through the button.
  fireEvent.keyDown(volume(), { key: 'Home' });
  fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
  expect(next.volume).toBe(0.5);
});

it('brings the previous level back when unmuted', () => {
  localStorage.setItem(SOUND, JSON.stringify({ volume: 0.3, muted: true }));
  const { media } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
  expect(media.muted).toBe(false);
  expect(volume()).toHaveAttribute('aria-valuetext', '30%');
});

it.each(['{broken', '{"volume":7}', '{"volume":"loud"}', '3'])(
  'ignores a saved volume it cannot use: %s',
  (saved) => {
    localStorage.setItem(SOUND, saved);
    expect(show().media.volume).toBe(1);
  },
);

it('keeps working when the browser blocks storage', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const { media } = show();
  fireEvent.keyDown(volume(), { key: 'ArrowDown' });
  expect(media.volume).toBeCloseTo(0.95);
  expect(volume()).toHaveAttribute('aria-valuetext', '95%');
});

it('turns the volume with the wheel over it, and leaves other scrolling alone', () => {
  const { media, container } = show();
  const wheel = (target: Element, init: WheelEventInit) => {
    const event = createEvent.wheel(target, init);
    fireEvent(target, event);
    return event.defaultPrevented;
  };
  const control = container.querySelector('.media-volume')!;
  expect(wheel(control, { deltaY: 100 })).toBe(true);
  expect(media.volume).toBeCloseTo(0.95);
  // Lines instead of pixels, as Firefox can report them.
  wheel(control, { deltaY: 3, deltaMode: 1 });
  expect(media.volume).toBeCloseTo(0.9);
  // One hard flick is capped instead of silencing everything.
  wheel(control, { deltaY: 5000 });
  expect(media.volume).toBeCloseTo(0.8);
  wheel(control, { deltaY: -100 });
  expect(media.volume).toBeCloseTo(0.85);
  expect(wheel(control, { deltaY: 100, ctrlKey: true })).toBe(false);
  expect(wheel(control, { deltaX: 100 })).toBe(false);
  expect(wheel(media, { deltaY: 100 })).toBe(false);
  expect(media.volume).toBeCloseTo(0.85);
});

it('plays with Space, even when the viewer opened with one of its arrows focused', () => {
  const { media } = show(clip, {
    around: (player) => (
      <>
        {player}
        <button>Previous file</button>
        <input aria-label="Name" />
      </>
    ),
  });
  const arrow = screen.getByRole('button', { name: 'Previous file' });
  arrow.focus();
  // Cancelled, so the browser does not also press the arrow.
  expect(space(arrow)).toBe(false);
  expect(media.paused).toBe(false);
  // Holding the key does not flicker, but still must not scroll the page.
  expect(fireEvent.keyDown(document.body, { key: ' ', repeat: true })).toBe(false);
  expect(media.paused).toBe(false);
  // Reached with Tab, the button is what Space is for.
  fireEvent.keyDown(document.body, { key: 'Tab' });
  expect(space(arrow)).toBe(true);
  expect(media.paused).toBe(false);
  // Back to the mouse.
  fireEvent.pointerDown(document.body);
  space(arrow);
  expect(media.paused).toBe(true);
  expect(space(screen.getByRole('textbox'))).toBe(true);
  fireEvent.keyDown(document.body, { key: ' ', ctrlKey: true });
  expect(media.paused).toBe(true);
});

it('leaves Space alone behind another dialog or in an inactive viewer', () => {
  const { media, rerender } = show(clip, {
    around: (player) => (
      <>
        {player}
        <div role="dialog">
          <p data-testid="other">Delete?</p>
        </div>
      </>
    ),
  });
  space(screen.getByTestId('other'));
  expect(media.paused).toBe(true);
  rerender(
    <NextIntlClientProvider locale="en" messages={en}>
      <div inert>
        <FilePreview file={song} />
      </div>
    </NextIntlClientProvider>,
  );
  space();
  expect(play).not.toHaveBeenCalled();
});

it('hides the bar while a video plays, and brings it back on any sign of life', () => {
  vi.useFakeTimers();
  const { media } = show();
  const player = screen.getByRole('group');
  expect(player).not.toHaveAttribute('data-resting');
  fireEvent.click(media);
  expect(player).not.toHaveAttribute('data-resting');
  act(() => vi.advanceTimersByTime(1_800));
  expect(player).toHaveAttribute('data-resting');
  fireEvent.pointerMove(player);
  expect(player).not.toHaveAttribute('data-resting');
  fireEvent.pointerLeave(player, { pointerType: 'mouse' });
  expect(player).toHaveAttribute('data-resting');
  // Waiting for data and a pause both need the bar.
  fireEvent.waiting(media);
  expect(player).not.toHaveAttribute('data-resting');
  fireEvent.playing(media);

  // On touch the first tap only shows the bar; the next one pauses.
  const tap = () => {
    fireEvent.pointerDown(media, { pointerType: 'touch' });
    fireEvent.pointerLeave(player, { pointerType: 'touch' });
    fireEvent.click(media);
  };
  tap();
  expect(media.paused).toBe(false);
  expect(player).not.toHaveAttribute('data-resting');
  tap();
  expect(media.paused).toBe(true);
});

function allowFullscreen(request = vi.fn().mockResolvedValue(undefined)) {
  let element: Element | null = null;
  const exit = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: request,
  });
  return {
    request,
    exit,
    become: (next: Element | null) => {
      element = next;
      fireEvent(document, new Event('fullscreenchange'));
    },
  };
}

it('enters fullscreen by button or double click, seeks with the arrows there, and leaves', async () => {
  const { request, exit, become } = allowFullscreen();
  const { media } = show();
  const player = screen.getByRole('group');
  // Outside fullscreen the arrows belong to the viewer.
  expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' })));
  expect(request.mock.contexts[0]).toBe(player);
  become(player);
  expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(false);
  expect(media.currentTime).toBe(5);
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
  expect(media.currentTime).toBe(0);
  expect(fireEvent.keyDown(document.body, { key: 'ArrowUp' })).toBe(true);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' })));
  expect(exit).toHaveBeenCalledOnce();
  become(null);
  await act(async () => fireEvent.doubleClick(media));
  expect(request).toHaveBeenCalledTimes(2);
});

it('says so when fullscreen is refused, and clears it on the next try', async () => {
  const { request } = allowFullscreen(vi.fn().mockRejectedValueOnce(new Error('denied')));
  show();
  const button = screen.getByRole('button', { name: 'Enter fullscreen' });
  await act(async () => fireEvent.click(button));
  expect(screen.getByRole('status')).toHaveTextContent(en.shelf.viewerFullscreenFailed);
  request.mockResolvedValue(undefined);
  await act(async () => fireEvent.click(button));
  expect(screen.queryByRole('status')).toBeNull();
});

it("uses the video's own fullscreen on iPhone and offers none where there is none", async () => {
  const { unmount, media } = show();
  expect(screen.queryByRole('button', { name: 'Enter fullscreen' })).toBeNull();
  await act(async () => fireEvent.doubleClick(media));
  expect(screen.queryByRole('status')).toBeNull();
  unmount();
  const enter = vi.fn();
  Object.defineProperty(HTMLVideoElement.prototype, 'webkitEnterFullscreen', {
    configurable: true,
    value: enter,
  });
  try {
    show();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' })),
    );
    expect(enter).toHaveBeenCalledOnce();
  } finally {
    Reflect.deleteProperty(HTMLVideoElement.prototype, 'webkitEnterFullscreen');
  }
});

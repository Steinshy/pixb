// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import type { FileKind, MediaDisplayFile } from '@/types/library';
import { SlideshowButton } from '@/components/shelf/slideshow/SlideshowButton';
import type { SlideSource } from '@/components/shelf/slideshow/useSlides';

const file = (id: number, kind: FileKind = 'image'): MediaDisplayFile => ({
  id: String(id),
  name: `File ${id}`,
  mime: 'any/type',
  size: '10',
  createdAt: '2026-01-01',
  kind,
  links: {
    live: null,
    original: `/raw/${id}`,
    download: null,
    thumbnail: null,
    poster: null,
    preview: null,
  },
});
const more = vi.fn();
const source = (files: MediaDisplayFile[], rest: Partial<SlideSource> = {}): SlideSource => ({
  files,
  hasMore: false,
  loading: false,
  failed: false,
  onLoadMore: more,
  ...rest,
});
const view = (value: SlideSource, iconOnly = false) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <SlideshowButton source={value} iconOnly={iconOnly} />
  </NextIntlClientProvider>
);
const start = () => fireEvent.click(screen.getByRole('button', { name: 'Slideshow' }));
const media = (id: number) =>
  document.querySelector<HTMLElement>(`.slideshow-slide [src="/raw/${id}"]`)!;
const load = (id: number) =>
  fireEvent(media(id), new Event(media(id).tagName === 'VIDEO' ? 'loadeddata' : 'load'));
const visible = () =>
  [...document.querySelectorAll('.slideshow-slide[data-visible] > *')].map((element) =>
    element.getAttribute('src'),
  );
const shown = () =>
  document.querySelector('.slideshow-slide[aria-hidden="false"] > *')?.getAttribute('src');
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const press = (key: string) => fireEvent.keyDown(document.body, { key });
const button = (name: string) => screen.getByRole('button', { name });

let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  play = vi.fn(async () => undefined);
  pause = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as never);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause as never);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const [target, key] of [
    [HTMLElement.prototype, 'requestFullscreen'],
    [document, 'exitFullscreen'],
    [document, 'fullscreenElement'],
    [document, 'hidden'],
    [navigator, 'wakeLock'],
  ] as const)
    Reflect.deleteProperty(target, key);
});

it('shows each photo for five seconds once it has loaded, and stops on the last', async () => {
  render(view(source([file(1), file(2)])));
  start();
  await wait(9_000);
  expect(shown()).toBe('/raw/1');
  expect(visible()).toEqual([]);
  load(1);
  expect(visible()).toEqual(['/raw/1']);
  await wait(4_900);
  expect(shown()).toBe('/raw/1');
  await wait(200);
  // The first stays in sight until the second can be seen.
  expect(shown()).toBe('/raw/2');
  expect(visible()).toEqual(['/raw/1']);
  load(2);
  expect(visible()).toEqual(['/raw/2']);
  await wait(5_000);
  expect(shown()).toBe('/raw/2');
  expect(button('Play')).toBeInTheDocument();
  expect(button('Next file')).toBeDisabled();
  fireEvent.click(button('Play'));
  expect(shown()).toBe('/raw/1');
  expect(button('Pause')).toBeInTheDocument();
});

it('skips music and documents, and is not offered when there is nothing to show', () => {
  const { rerender } = render(
    view(source([file(1, 'audio'), file(2, 'document'), file(3), file(4, 'other')])),
  );
  start();
  expect(shown()).toBe('/raw/3');
  expect(button('Next file')).toBeDisabled();
  press('Escape');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  rerender(view(source([file(1, 'audio')])));
  expect(button('Slideshow')).toBeDisabled();
  rerender(view(source([]), true));
  expect(button('Slideshow')).toBeDisabled();
});

it('pauses with Space and moves with the arrows', async () => {
  render(view(source([file(1), file(2), file(3)])));
  start();
  load(1);
  press(' ');
  await wait(20_000);
  expect(shown()).toBe('/raw/1');
  press('ArrowRight');
  expect(shown()).toBe('/raw/2');
  press('ArrowLeft');
  press('ArrowLeft');
  expect(shown()).toBe('/raw/1');
  expect(button('Previous file')).toBeDisabled();
  press(' ');
  await wait(5_000);
  expect(shown()).toBe('/raw/2');
  fireEvent.click(button('Next file'));
  expect(shown()).toBe('/raw/3');
  fireEvent.click(button('Previous file'));
  expect(shown()).toBe('/raw/2');
});

it('hides the controls while it plays, until something moves', async () => {
  render(view(source([file(1), file(2)])));
  start();
  const stage = document.querySelector('.slideshow-stage')!;
  expect(stage).not.toHaveAttribute('data-resting');
  await wait(2_000);
  expect(stage).toHaveAttribute('data-resting');
  fireEvent.pointerMove(document.body);
  expect(stage).not.toHaveAttribute('data-resting');
  press(' ');
  await wait(5_000);
  expect(stage).not.toHaveAttribute('data-resting');
});

it('plays a video to its end before moving on', async () => {
  render(view(source([file(1, 'video'), file(2)])));
  start();
  await wait(0);
  expect(play).toHaveBeenCalledTimes(1);
  load(1);
  await wait(60_000);
  expect(shown()).toBe('/raw/1');
  press(' ');
  expect(pause).toHaveBeenCalled();
  press(' ');
  expect(play).toHaveBeenCalledTimes(2);
  fireEvent.ended(media(1));
  expect(shown()).toBe('/raw/2');
});

it('waits for a press when the browser refuses to start a video', async () => {
  play.mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotAllowedError' }));
  render(view(source([file(1, 'video')])));
  start();
  await wait(0);
  expect(button('Play')).toBeInTheDocument();
  play.mockRejectedValueOnce(Object.assign(new Error(), { name: 'AbortError' }));
  fireEvent.click(button('Play'));
  await wait(0);
  expect(button('Pause')).toBeInTheDocument();
});

it('passes over a video whose playable copy is still being made', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { headers: { 'X-PixB-Playback': 'pending' } })),
  );
  const pending = file(1, 'video');
  pending.links.preview = '/preview/1';
  render(view(source([pending, file(2)])));
  start();
  await wait(0);
  expect(shown()).toBe('/raw/2');
});

it('passes over a file that cannot be shown, in the direction it was going', async () => {
  render(view(source([file(1), file(2), file(3), file(4)])));
  start();
  load(1);
  // It failed before its turn came.
  fireEvent.error(media(2));
  expect(shown()).toBe('/raw/1');
  press('ArrowRight');
  expect(shown()).toBe('/raw/3');
  load(3);
  press('ArrowLeft');
  fireEvent.error(media(2));
  expect(shown()).toBe('/raw/1');
});

it('asks for more files before it runs out, and goes on when they arrive', async () => {
  const { rerender } = render(view(source([file(1)], { hasMore: true })));
  start();
  expect(more).toHaveBeenCalledTimes(1);
  rerender(view(source([file(1)], { hasMore: true, loading: true })));
  load(1);
  await wait(6_000);
  expect(shown()).toBe('/raw/1');
  expect(more).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  // A part with nothing to show is followed by the next one.
  rerender(view(source([file(1), file(2, 'audio')], { hasMore: true })));
  expect(more).toHaveBeenCalledTimes(2);
  rerender(view(source([file(1), file(2, 'audio')], { hasMore: true, loading: true })));
  rerender(view(source([file(1), file(2, 'audio'), file(3)])));
  expect(shown()).toBe('/raw/3');
});

it('pauses when more files cannot be loaded, and tries again on request', async () => {
  const { rerender } = render(view(source([file(1)], { hasMore: true, loading: true })));
  start();
  load(1);
  await wait(5_000);
  rerender(view(source([file(1)], { hasMore: true, failed: true })));
  expect(button('Play')).toBeInTheDocument();
  expect(more).not.toHaveBeenCalled();
  fireEvent.click(button('Next file'));
  expect(more).toHaveBeenCalledTimes(1);
});

it('keeps its place when the files behind it change, and closes when none is left', () => {
  const { rerender } = render(view(source([file(1), file(2), file(3)])));
  start();
  press('ArrowRight');
  rerender(view(source([file(9), file(1), file(2), file(3)])));
  expect(shown()).toBe('/raw/2');
  rerender(view(source([file(1), file(3)])));
  expect(shown()).toBe('/raw/3');
  rerender(view(source([])));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('fills the screen, and closes when the person leaves fullscreen', async () => {
  let surface: Element | null = null;
  const change = (element: Element | null) => {
    surface = element;
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  const exit = vi.fn(async () => change(null));
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => surface });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: vi.fn(async function (this: Element) {
      change(this);
    }),
  });
  render(view(source([file(1)])));
  start();
  await wait(0);
  expect(surface).toHaveClass('modal-backdrop');
  act(() => change(null));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(exit).not.toHaveBeenCalled();
  start();
  await wait(0);
  fireEvent.click(button('Close'));
  expect(exit).toHaveBeenCalledTimes(1);
});

it('still opens when fullscreen is refused', async () => {
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: vi.fn(async () => Promise.reject(new Error('refused'))),
  });
  render(view(source([file(1)])));
  start();
  await wait(0);
  expect(screen.getByRole('dialog', { name: 'Slideshow' })).toBeInTheDocument();
});

it('keeps the screen on only while playing, and pauses when the page is put away', async () => {
  const release = vi.fn(async () => undefined);
  const request = vi.fn(async () => ({ release }));
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  render(view(source([file(1), file(2)])));
  start();
  await wait(0);
  expect(request).toHaveBeenCalledWith('screen');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(button('Pause')).toBeInTheDocument();
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  expect(button('Play')).toBeInTheDocument();
  expect(release).toHaveBeenCalledTimes(1);
  // Pausing before the browser has answered lets go as soon as it does.
  press(' ');
  press(' ');
  await wait(0);
  expect(release).toHaveBeenCalledTimes(2);
});

it('shows a picture at once when the browser already had it', async () => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(800);
  render(view(source([file(1), file(2)])));
  start();
  await wait(0);
  expect(visible()).toEqual(['/raw/1']);
});

it('closes when nothing can be shown and the rest cannot be loaded', () => {
  const { rerender } = render(view(source([file(1)], { hasMore: true })));
  start();
  rerender(view(source([], { hasMore: true, failed: true })));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('stays open whatever the browser refuses about the screen', async () => {
  const refuse = vi.fn(async () => Promise.reject(new Error('refused')));
  let surface: Element | null = null;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => surface });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: refuse });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: vi.fn(async () => undefined),
  });
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: { request: vi.fn().mockRejectedValueOnce(new Error('low battery')) },
  });
  render(view(source([file(1)])));
  start();
  await wait(0);
  // Something else changed, before the slideshow itself filled the screen.
  act(() => void document.dispatchEvent(new Event('fullscreenchange')));
  expect(screen.getByRole('dialog', { name: 'Slideshow' })).toBeInTheDocument();
  vi.mocked(navigator.wakeLock.request).mockResolvedValue({ release: refuse } as never);
  press(' ');
  press(' ');
  await wait(0);
  surface = document.querySelector('.modal-backdrop');
  fireEvent.click(button('Close'));
  await wait(0);
  expect(refuse).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

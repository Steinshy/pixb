// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import { FilePreview } from '@/components/shelf/FilePreview';
import { MediaCard } from '@/components/shelf/MediaCard';
import { MobileLibraryViewer } from '@/components/shelf/MobileLibraryViewer';
import type { MediaDisplayFile } from '@/types/library';

const file = (id: string, live = true): MediaDisplayFile => ({
  id,
  name: `Photo ${id}.heic`,
  kind: 'image',
  mime: 'image/heic',
  size: '100',
  createdAt: '2026-01-01',
  links: {
    original: `/raw/${id}.heic`,
    download: `/dl/${id}.heic`,
    thumbnail: `/thumb/${id}`,
    poster: null,
    preview: `/preview/${id}`,
    live: live ? `/live/${id}` : null,
  },
});
const wrap = (node: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en}>
    {node}
  </NextIntlClientProvider>
);
const answer = (state: string) => ({
  ok: true,
  headers: new Headers({ 'X-PixB-Playback': state }),
});
const button = () => screen.getByRole('button', { name: en.shelf.livePhotoPlay });
const clip = () => document.querySelector('video') as HTMLVideoElement;
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

let fetchMock: ReturnType<typeof vi.fn>;
let play: ReturnType<typeof vi.spyOn>;
let pause: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fetchMock = vi.fn().mockResolvedValue(answer('ready'));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('stays still until asked, plays once with sound, then is still again', async () => {
  render(wrap(<FilePreview file={file('1')} />));
  await settle();
  expect(screen.getByRole('img')).toHaveAttribute('src', '/preview/1');
  expect(play).not.toHaveBeenCalled();
  expect(clip()).toHaveAttribute('src', '/live/1');
  expect(clip().controls).toBe(false);

  fireEvent.click(button());
  expect(play).toHaveBeenCalledOnce();
  expect(clip().muted).toBe(false);
  expect(button()).toHaveAttribute('aria-busy', 'true');
  // The still stays in view until there is something to show over it.
  expect(clip()).not.toHaveAttribute('data-playing');
  fireEvent.playing(clip());
  expect(clip()).toHaveAttribute('data-playing');
  expect(button()).toHaveAttribute('aria-pressed', 'true');
  fireEvent.ended(clip());
  expect(clip()).not.toHaveAttribute('data-playing');
  expect(button()).toHaveAttribute('aria-pressed', 'false');
});

it('stops when pressed again, and keeps the volume chosen in the player', async () => {
  localStorage.setItem('pixb-player-sound', JSON.stringify({ volume: 0.3, muted: true }));
  render(wrap(<FilePreview file={file('1')} />));
  await settle();
  fireEvent.click(button());
  expect(clip().volume).toBe(0.3);
  expect(clip().muted).toBe(true);
  fireEvent.playing(clip());
  fireEvent.click(button());
  expect(pause).toHaveBeenCalledOnce();
  expect(button()).toHaveAttribute('aria-pressed', 'false');
});

it('waits while the clip is being prepared', async () => {
  fetchMock.mockResolvedValueOnce(answer('pending'));
  render(wrap(<FilePreview file={file('1')} />));
  await settle();
  expect(button()).toBeDisabled();
  expect(button()).toHaveAttribute('title', en.shelf.playbackPreparing);
  expect(clip()).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(button()).toBeEnabled();
});

it('says when it can’t play, keeps the photo and can be tried again', async () => {
  const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  play.mockRejectedValueOnce(new DOMException('no', 'NotSupportedError'));
  render(wrap(<FilePreview file={file('1')} />));
  await settle();
  fireEvent.click(button());
  expect(await screen.findByText(en.shelf.livePhotoFailed)).toBeInTheDocument();
  expect(screen.getByRole('img')).toBeInTheDocument();
  fireEvent.error(clip());
  Object.defineProperty(clip(), 'error', { configurable: true, value: { code: 4 } });
  fireEvent.click(button());
  expect(load).toHaveBeenCalledOnce();
  expect(screen.queryByText(en.shelf.livePhotoFailed)).toBeNull();
});

it('takes stopping before the start for what it is', async () => {
  play.mockRejectedValueOnce(new DOMException('stopped', 'AbortError'));
  render(wrap(<FilePreview file={file('1')} />));
  await settle();
  fireEvent.click(button());
  fireEvent.click(button());
  await settle();
  expect(screen.queryByText(en.shelf.livePhotoFailed)).toBeNull();
});

it('starts still again on the next photo of the open viewer, without mixing the two', async () => {
  let refuse: (error: Error) => void = () => {};
  play.mockReturnValueOnce(new Promise<void>((_, reject) => (refuse = reject)));
  const viewer = (shown: MediaDisplayFile) =>
    wrap(
      <MobileLibraryViewer
        file={shown}
        position={1}
        total={1}
        onClose={() => {}}
        onNavigate={() => {}}
      />,
    );
  const { rerender } = render(viewer(file('1')));
  await settle();
  fireEvent.click(button());
  fetchMock.mockResolvedValueOnce(answer('pending'));
  rerender(viewer(file('2')));
  // What was known about the first clip says nothing about the second.
  expect(button()).toBeDisabled();
  await act(async () => refuse(new Error('late')));
  expect(screen.queryByText(en.shelf.livePhotoFailed)).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(clip()).toHaveAttribute('src', '/live/2');
  expect(button()).toHaveAttribute('aria-pressed', 'false');

  rerender(viewer(file('3', false)));
  expect(screen.queryByRole('button', { name: en.shelf.livePhotoPlay })).toBeNull();
  expect(clip()).toBeNull();
});

it('offers nothing to play over a photo that can’t be shown', async () => {
  render(
    wrap(
      <MobileLibraryViewer
        file={file('1')}
        position={1}
        total={1}
        onClose={() => {}}
        onNavigate={() => {}}
      />,
    ),
  );
  await settle();
  fireEvent.click(button());
  fireEvent.playing(clip());
  fireEvent.error(screen.getByRole('img', { name: 'Photo 1.heic' }));
  expect(clip()).toBeNull();
  // Like the zoom button beside it.
  expect(screen.getByRole('button', { name: en.shelf.viewerZoomIn })).toBeDisabled();
  expect(button()).toBeDisabled();
  expect(button()).toHaveAttribute('aria-pressed', 'false');
  expect(button()).not.toHaveAttribute('aria-busy');
});

it('marks its tile, for eyes and screen readers', () => {
  const { container, rerender } = render(wrap(<MediaCard file={file('1')} onOpen={() => {}} />));
  expect(container.querySelector('.file-kind-indicator')).toHaveAttribute('title', 'Live Photo');
  expect(screen.getByRole('button')).toHaveAccessibleDescription('Live Photo');
  rerender(wrap(<MediaCard file={file('1', false)} onOpen={() => {}} />));
  expect(container.querySelector('.file-kind-indicator')).toBeNull();
});

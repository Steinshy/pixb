// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { ViewerMedia } from '@/components/shelf/ViewerMedia';
import { FilePreview, FileThumbnail } from '@/components/shelf/FilePreview';
import type { LibraryFile } from '@/types/library';

const file: LibraryFile = {
  id: '1',
  name: 'Photo.png',
  kind: 'image',
  mime: 'image/png',
  size: '100',
  createdAt: '2026-01-01',
  timelineAt: '2026-01-01T00:00:00.000Z',
  favorite: false,
  shared: false,
  passwordProtected: false,
  expiresAt: null,
  collections: [],
  links: {
    original: '/raw/1',
    download: '/dl/1',
    thumbnail: null,
    poster: null,
    preview: null,
    live: null,
    share: '/s/1',
  },
};
function tree(item = file) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <ViewerMedia file={item}>
        <button>Next file</button>
      </ViewerMedia>
    </NextIntlClientProvider>
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows a HEIC photo through its browser preview and other images as their original', () => {
  const heic = { ...file, mime: 'image/heic', links: { ...file.links, preview: '/preview/1' } };
  const { container, rerender } = render(tree(heic));
  expect(container.querySelector('.file-preview img')).toHaveAttribute('src', '/preview/1');
  rerender(tree(file));
  expect(container.querySelector('.file-preview img')).toHaveAttribute('src', '/raw/1');
});

it('holds the previous media height until the next image is ready', () => {
  let height = 500;
  let ready = false;
  let resize = () => {};
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockImplementation(() => ready);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const { container, rerender } = render(tree());
  expect(container.querySelector('img')).toHaveAttribute('draggable', 'false');
  const stage = container.querySelector<HTMLElement>('.viewer-media-stage')!;
  ready = true;
  fireEvent.load(container.querySelector('img')!);
  expect(stage.style.height).toBe('500px');
  ready = false;
  height = 260;
  rerender(
    tree({ ...file, id: '2', name: 'Small.png', links: { ...file.links, original: '/raw/2' } }),
  );
  resize();
  expect(stage.style.height).toBe('500px');
  ready = true;
  fireEvent.load(container.querySelector('img')!);
  expect(stage.style.height).toBe('260px');
});

it("takes the next picture's shape at once when its size is known, before it loads", () => {
  let height = 500;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
  const { container, rerender } = render(tree());
  const stage = container.querySelector<HTMLElement>('.viewer-media-stage')!;
  // Unknown size: the stage keeps waiting for the load, as before.
  expect(stage.style.height).toBe('');
  expect(container.querySelector('img')).not.toHaveAttribute('width');
  height = 640;
  rerender(
    tree({
      ...file,
      id: '2',
      name: 'Portrait.jpg',
      dimensions: { width: 3024, height: 4032 },
      links: { ...file.links, original: '/raw/2' },
    }),
  );
  const image = container.querySelector('img')!;
  expect(image).toHaveAttribute('width', '3024');
  expect(image).toHaveAttribute('height', '4032');
  expect(stage.style.height).toBe('640px');
  // Still loading: the picture stays hidden behind the loading mark in its reserved shape.
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
});

it('measures cached images, follows viewport changes and disconnects on close', () => {
  let height = 480;
  let resize = () => {};
  const disconnect = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const { container, unmount } = render(tree());
  const stage = container.querySelector<HTMLElement>('.viewer-media-stage')!;
  expect(stage.style.height).toBe('480px');
  height = 360;
  resize();
  expect(stage.style.height).toBe('360px');
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

it('shows Flow until an image loads, resets for the next file, and clears it on failure', () => {
  const { container, rerender } = render(tree());
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  expect(container.querySelector('.file-preview')).toHaveAttribute('aria-busy', 'true');
  fireEvent.load(container.querySelector('img')!);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  rerender(tree({ ...file, id: '2', links: { ...file.links, original: '/raw/2' } }));
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.error(container.querySelector('img')!);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByText(messages.shelf.previewFallback)).toBeInTheDocument();
});

it('does not leave cached images in a perpetual loading state', () => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(960);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(640);
  render(tree());
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('shows media loading for metadata and buffering, then recovers', () => {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <FilePreview file={{ ...file, kind: 'video', mime: 'video/mp4' }} />
    </NextIntlClientProvider>,
  );
  const video = container.querySelector('video')!;
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.loadedMetadata(video);
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.loadedData(video);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.waiting(video);
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.playing(video);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.waiting(video);
  fireEvent.error(video);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByText(messages.shelf.playbackFallback)).toBeInTheDocument();
});

it('resolves PDF loading and replaces failed previews with the download fallback', () => {
  const item = {
    ...file,
    kind: 'document' as const,
    mime: 'application/pdf',
    links: { ...file.links, preview: '/preview/1' },
  };
  const preview = (value: LibraryFile) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <FilePreview file={value} />
    </NextIntlClientProvider>
  );
  const { container, rerender } = render(preview(item));
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.load(container.querySelector('object')!);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  rerender(preview({ ...item, id: '2' }));
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.error(container.querySelector('object')!);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(container.querySelector('object')).not.toBeInTheDocument();
});

it('shows thumbnail feedback until the image arrives and a fallback if it fails', () => {
  const { container } = render(
    <FileThumbnail file={{ ...file, links: { ...file.links, thumbnail: '/thumb/1' } }} />,
  );
  expect(container.querySelector('.thumbnail-loading')).toBeInTheDocument();
  fireEvent.load(container.querySelector('img')!);
  expect(container.querySelector('.thumbnail-loading')).not.toBeInTheDocument();
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('.file-placeholder')).toBeInTheDocument();
});

it('handles audio metadata, buffering and recovery', () => {
  const ready = vi.fn();
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <FilePreview file={{ ...file, kind: 'audio' }} onReady={ready} />
    </NextIntlClientProvider>,
  );
  const audio = container.querySelector('audio')!;
  // Loading shows on the play button, not on top of the player; the name is the viewer's to show.
  expect(screen.getByRole('status', { name: 'Loading…' })).toHaveClass('media-play-waiting');
  expect(container.querySelector('.media-loading')).not.toBeInTheDocument();
  expect(screen.queryByText(file.name)).not.toBeInTheDocument();
  fireEvent.loadedMetadata(audio);
  expect(ready).toHaveBeenCalledWith(undefined);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.waiting(audio);
  expect(screen.getByRole('status')).toBeInTheDocument();
  fireEvent.playing(audio);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.waiting(audio);
  fireEvent.canPlay(audio);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.error(audio);
  expect(container.querySelector('audio')).not.toBeInTheDocument();
});

it.each([1, 2])(
  'handles cached video at readyState %s and reports its dimensions',
  (readyState) => {
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(readyState);
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1920);
    vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(1080);
    const ready = vi.fn();
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <FilePreview
          file={{ ...file, kind: 'video', links: { ...file.links, poster: '/poster/1' } }}
          onReady={ready}
        />
      </NextIntlClientProvider>,
    );
    expect(ready).toHaveBeenCalledWith({ width: 1920, height: 1080 });
    expect(container.querySelector('video')).toHaveAttribute('poster', '/poster/1');
    expect(container.querySelector('.file-preview')).toHaveAttribute(
      'aria-busy',
      String(readyState < 2),
    );
    fireEvent.canPlay(container.querySelector('video')!);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  },
);

it('recognizes cached audio and thumbnail success and failure', () => {
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(1);
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  const width = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(320);
  const { container, rerender } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <FilePreview file={{ ...file, kind: 'audio' }} />
      <FileThumbnail file={{ ...file, links: { ...file.links, thumbnail: '/thumb/1' } }} priority />
    </NextIntlClientProvider>,
  );
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(container.querySelector('.thumbnail-loading')).not.toBeInTheDocument();
  expect(container.querySelector('img')).toHaveAttribute('fetchpriority', 'high');
  width.mockReturnValue(0);
  rerender(
    <FileThumbnail file={{ ...file, links: { ...file.links, thumbnail: '/thumb/broken' } }} />,
  );
  expect(container.querySelector('img')).not.toBeInTheDocument();
  expect(container.querySelector('.file-placeholder')).toHaveTextContent('PNG');
});

it('shows the file type placeholder when no thumbnail exists', () => {
  const { container } = render(<FileThumbnail file={file} />);
  expect(container.querySelector('img')).not.toBeInTheDocument();
  expect(container.querySelector('.file-placeholder')).toHaveTextContent('PNG');
});

it('waits for video data before measuring and coalesces repeated errors into one frame', () => {
  let readyState = 0;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockImplementation(() => readyState);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  const cancelFrame = vi.fn();
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
  const { container } = render(tree({ ...file, kind: 'video', mime: 'video/mp4' }));
  const stage = container.querySelector<HTMLElement>('.viewer-media-stage')!;
  const video = container.querySelector('video')!;
  fireEvent.loadedMetadata(video);
  expect(stage.style.height).toBe('');
  readyState = 1;
  fireEvent.loadedMetadata(video);
  expect(stage.style.height).toBe('300px');
  const content = container.querySelector('.viewer-media-content')!;
  fireEvent.error(content);
  fireEvent.error(content);
  expect(cancelFrame).toHaveBeenCalledWith(1);
  expect(frames).toHaveLength(2);
});

it('takes the shape of a Live Photo from its still, before the clip has loaded anything', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(438);
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(300);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, headers: new Headers({ 'X-PixB-Playback': 'ready' }) })),
  );
  const { container } = render(tree({ ...file, links: { ...file.links, live: '/live/1' } }));
  await waitFor(() => expect(container.querySelector('video')).toBeInTheDocument());
  const stage = container.querySelector<HTMLElement>('.viewer-media-stage')!;
  stage.style.height = '';
  fireEvent.load(container.querySelector('img')!);
  expect(stage.style.height).toBe('438px');
});

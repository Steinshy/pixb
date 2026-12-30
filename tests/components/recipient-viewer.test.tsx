// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { Recipient } from '@/components/shelf/Recipient';
import type { LibraryFile } from '@/types/library';

vi.mock('@/components/shelf/AppearanceControls', () => ({ ThemeToggle: () => null }));
const file: LibraryFile = {
  id: '1',
  name: 'A very detailed picture.png',
  mime: 'image/png',
  size: '2097152',
  createdAt: '2026-10-30',
  timelineAt: '2026-01-01T00:00:00.000Z',
  kind: 'image',
  shared: true,
  passwordProtected: false,
  expiresAt: null,
  favorite: false,
  collections: [],
  links: {
    original: '/raw/test',
    download: '/dl/test',
    share: '/s/test',
    thumbnail: null,
    poster: null,
    preview: null,
    live: null,
  },
};
let resize: () => void;
beforeEach(() => {
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => false });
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
  vi.stubGlobal(
    'PointerEvent',
    class extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'])
    Reflect.deleteProperty(document, key);
  for (const key of ['requestFullscreen', 'setPointerCapture'])
    Reflect.deleteProperty(HTMLElement.prototype, key);
});
function setup(item = file) {
  const result = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Recipient file={item} />
    </NextIntlClientProvider>,
  );
  if (item.kind === 'image') {
    act(() => resize());
    const image = result.container.querySelector<HTMLImageElement>('.recipient-image-stage img')!;
    Object.defineProperties(image, {
      naturalWidth: { value: 2400 },
      naturalHeight: { value: 1200 },
    });
    fireEvent.load(image);
  }
  return result;
}

it('shows the browser preview of a HEIC photo instead of the original browsers cannot decode', () => {
  const heic = {
    ...file,
    name: 'IMG_0001.HEIC',
    mime: 'image/heic',
    links: { ...file.links, preview: '/preview/test' },
  };
  const { container } = setup(heic);
  expect(container.querySelector('.recipient-image-stage img')).toHaveAttribute(
    'src',
    '/preview/test',
  );
  expect(screen.queryByText(messages.shelf.previewFallback)).not.toBeInTheDocument();
});

const preview = { ...file.links, preview: '/preview/test' };
it.each([
  ['TIFF · 6000 × 3000 · 2 MB', 'image/tiff', { width: 6000, height: 3000 }, preview],
  ['HEIC · 3024 × 4032 · 2 MB', 'image/heic', { width: 3024, height: 4032 }, preview],
  // Unknown: the preview that loaded says nothing about the photo.
  ['HEIC · 2 MB', 'image/heic', null, preview],
  ['JPEG · 2400 × 1200 · 2 MB', 'image/jpeg', { width: 2400, height: 1200 }, file.links],
  ['JPEG · 2400 × 1200 · 2 MB', 'image/jpeg', null, file.links],
])('gives the size of the photo, not of its preview: %s', (line, mime, dimensions, links) => {
  setup({ ...file, mime, dimensions, links });
  expect(screen.getByText(line)).toBeInTheDocument();
});

it('fits a loaded image before the first ResizeObserver notification', () => {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Recipient file={file} />
    </NextIntlClientProvider>,
  );
  const image = container.querySelector<HTMLImageElement>('.recipient-image-stage img')!;
  Object.defineProperties(image, { naturalWidth: { value: 2400 }, naturalHeight: { value: 1200 } });
  fireEvent.load(image);
  fireEvent.click(screen.getByRole('button', { name: 'Original size' }));
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(3)' });
});

it('loads without a layout collapse and offers original-size zoom, bounded pan and keyboard reset', () => {
  const { container } = setup();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
  expect(screen.getByText('PNG · 2400 × 1200 · 2 MB')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute(
    'href',
    '/dl/test',
  );
  const image = screen.getByRole('img', { name: file.name });
  const stage = container.querySelector('.recipient-image-stage')!;
  fireEvent.click(screen.getByRole('button', { name: 'Original size' }));
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(3)' });
  fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(stage, { pointerId: 1, clientX: 10000, clientY: 10000 });
  fireEvent.pointerUp(stage, { pointerId: 1 });
  fireEvent.click(stage);
  expect(image).toHaveStyle({ transform: 'translate(800px, 400px) scale(3)' });
  fireEvent.keyDown(stage, { key: 'Escape' });
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(1)' });
});

it('supports two-pointer pinch zoom and resets the fit after resizing', () => {
  const { container } = setup();
  const stage = container.querySelector('.recipient-image-stage')!;
  const image = screen.getByRole('img', { name: file.name });
  fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
  fireEvent.pointerDown(stage, { pointerId: 2, button: 0, clientX: 200, clientY: 100 });
  fireEvent.pointerMove(stage, { pointerId: 2, clientX: 300, clientY: 100 });
  expect(image.style.transform).toContain('scale(2)');
  fireEvent.pointerCancel(stage, { pointerId: 1 });
  fireEvent.pointerCancel(stage, { pointerId: 2 });
  act(() => resize());
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(1)' });
});

it('keeps a download available if the image fails', () => {
  setup();
  fireEvent.error(screen.getByRole('img', { name: file.name }));
  expect(screen.getByText(messages.shelf.previewFallback)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
  expect(screen.getByRole('link', { name: 'Download original' })).toBeInTheDocument();
});

it('resolves video loading, reports dimensions, and plays inline in the shared player', () => {
  const { container } = setup({ ...file, kind: 'video', mime: 'video/mp4' });
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  const video = container.querySelector('video')!;
  Object.defineProperties(video, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
  fireEvent.loadedMetadata(video);
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  fireEvent.loadedData(video);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByText('MP4 · 1920 × 1080 · 2 MB')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  expect(video).toHaveAttribute('playsinline');
});

it('handles fullscreen entry and exit', async () => {
  vi.spyOn(document, 'fullscreenEnabled', 'get').mockReturnValue(true);
  const enter = vi.fn().mockResolvedValue(undefined);
  const exit = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: enter,
  });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
  const { container } = setup();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' })));
  expect(enter).toHaveBeenCalledOnce();
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: container.querySelector('.recipient-media'),
  });
  fireEvent(document, new Event('fullscreenchange'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' })));
  expect(exit).toHaveBeenCalledOnce();
});

it('zooms and pans from the keyboard only once the image is ready', () => {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Recipient file={file} />
    </NextIntlClientProvider>,
  );
  const stage = container.querySelector('.recipient-image-stage')!;
  const image = container.querySelector<HTMLImageElement>('.recipient-image-stage img')!;
  fireEvent.keyDown(stage, { key: 'Enter' });
  expect(stage).toHaveAttribute('aria-disabled', 'true');
  expect(image).not.toHaveStyle({ transform: 'translate(0px, 0px) scale(3)' });

  act(() => resize());
  Object.defineProperties(image, { naturalWidth: { value: 2400 }, naturalHeight: { value: 1200 } });
  fireEvent.load(image);
  fireEvent.keyDown(stage, { key: 'ArrowLeft' });
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(1)' });

  fireEvent.keyDown(stage, { key: 'Enter' });
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(3)' });
  fireEvent.keyDown(stage, { key: 'ArrowLeft' });
  fireEvent.keyDown(stage, { key: 'ArrowUp' });
  expect(image).toHaveStyle({ transform: 'translate(60px, 60px) scale(3)' });
  fireEvent.keyDown(stage, { key: ' ' });
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(1)' });
});

it('ignores secondary-button presses on the image', () => {
  const { container } = setup();
  const stage = container.querySelector('.recipient-image-stage')!;
  const image = screen.getByRole('img', { name: file.name });
  fireEvent.pointerDown(stage, { pointerId: 1, button: 2, clientX: 0, clientY: 0 });
  fireEvent.pointerUp(stage, { pointerId: 1, button: 2 });
  expect(image).toHaveStyle({ transform: 'translate(0px, 0px) scale(1)' });
  expect(stage).not.toHaveAttribute('data-interacting');
});

it('reports a refused fullscreen request for non-image files', async () => {
  vi.spyOn(document, 'fullscreenEnabled', 'get').mockReturnValue(true);
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: vi.fn().mockRejectedValue(new Error('denied')),
  });
  const { container } = setup({ ...file, kind: 'document', mime: 'application/pdf' });
  expect(container.querySelector('.recipient-tools-end')).toBeInTheDocument();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' })));
  expect(screen.getByText(messages.shelf.viewerFullscreenFailed)).toHaveAttribute('role', 'status');
});

it('offers a single fullscreen button for a video: the one in its player', () => {
  vi.spyOn(document, 'fullscreenEnabled', 'get').mockReturnValue(true);
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: vi.fn(),
  });
  const { container } = setup({ ...file, kind: 'video', mime: 'video/mp4' });
  expect(container.querySelector('.media-player')).toContainElement(
    screen.getByRole('button', { name: 'Enter fullscreen' }),
  );
  expect(container.querySelector('.recipient-tools')).not.toBeInTheDocument();
});

it('offers no fullscreen for music', () => {
  vi.spyOn(document, 'fullscreenEnabled', 'get').mockReturnValue(true);
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: vi.fn(),
  });
  setup({ ...file, kind: 'audio', mime: 'audio/ogg' });
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
});

it('describes files of an unknown type and ignores readiness without dimensions', () => {
  const { container } = setup({ ...file, kind: 'audio', mime: 'audio' });
  fireEvent.loadedMetadata(container.querySelector('audio')!);
  expect(screen.getByText(`${messages.shelf.viewerFile} · 2 MB`)).toBeInTheDocument();
});

it('steps zoom with the desktop buttons and returns from original size to fit', () => {
  const { container } = setup();
  const image = screen.getByRole('img', { name: file.name });
  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
  expect(image.style.transform).toContain('scale(1.5)');
  fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
  expect(image.style.transform).toContain('scale(1)');
  fireEvent.click(screen.getByRole('button', { name: 'Original size' }));
  fireEvent.click(container.querySelector('.recipient-fit')!);
  expect(image.style.transform).toContain('scale(1)');
});

it('does not zoom on click after a drag, before loading or after a failure', () => {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Recipient file={file} />
    </NextIntlClientProvider>,
  );
  const stage = container.querySelector('.recipient-image-stage')!;
  const image = container.querySelector<HTMLImageElement>('.recipient-image-stage img')!;
  fireEvent.load(image);
  fireEvent.click(stage);
  expect(image.style.transform).toContain('scale(1)');
  Object.defineProperties(image, { naturalWidth: { value: 2400 }, naturalHeight: { value: 1200 } });
  fireEvent.load(image);
  fireEvent.click(stage);
  expect(image.style.transform).toContain('scale(3)');
  fireEvent.click(stage);
  fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(stage, { pointerId: 1, clientX: 50, clientY: 0 });
  fireEvent.pointerUp(stage, { pointerId: 1 });
  fireEvent.click(stage);
  expect(image.style.transform).toContain('scale(1)');
  fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerUp(stage, { pointerId: 1 });
  fireEvent.error(image);
  fireEvent.click(stage);
  expect(screen.getByText(messages.shelf.previewFallback)).toBeInTheDocument();
});

it.each([
  [0, true],
  [2400, false],
])('handles an image already complete at hydration with width %i', (width, failed) => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(width / 2);
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Recipient file={file} />
    </NextIntlClientProvider>,
  );
  expect(screen.queryByText(messages.shelf.previewFallback) !== null).toBe(failed);
});

// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { FilePreview } from '@/components/shelf/FilePreview';
import type { MediaDisplayFile } from '@/types/library';

const clip: MediaDisplayFile = {
  id: '9',
  name: 'IMG_0001.MOV',
  kind: 'video',
  mime: 'video/quicktime',
  size: '100',
  createdAt: '2026-01-01',
  links: {
    original: '/raw/9.mov',
    download: '/dl/9.mov',
    thumbnail: '/thumb/9',
    poster: '/cover/9',
    preview: '/preview/9',
    live: null,
  },
};
const answer = (state: string, progress?: number) => ({
  ok: true,
  headers: new Headers({
    'X-PixB-Playback': state,
    ...(progress !== undefined && { 'X-PixB-Playback-Progress': String(progress) }),
  }),
});
function show(file = clip, locale: 'en' | 'fr' = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : fr}>
      <FilePreview file={file} />
    </NextIntlClientProvider>,
  );
}
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits calmly while the playable copy is made, then plays it', async () => {
  fetchMock
    .mockResolvedValueOnce(answer('pending'))
    .mockResolvedValueOnce(answer('pending', 42))
    .mockResolvedValueOnce(answer('ready'));
  const { container } = show();
  expect(container.querySelector('video')).toBeNull();
  expect(await screen.findByText(en.shelf.playbackPreparing)).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '0');
  // No spinner on top of the waiting note: it is the status.
  expect(container.querySelector('.media-loading')).toBeNull();
  expect(fetchMock).toHaveBeenCalledWith(
    '/preview/9',
    expect.objectContaining({ method: 'HEAD', cache: 'no-store' }),
  );

  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(screen.getByText('Getting this video ready to play · 42%')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '42');

  await act(() => vi.advanceTimersByTimeAsync(3_000));
  const video = container.querySelector('video');
  expect(video).toHaveAttribute('src', '/preview/9');
  expect(video).toHaveAttribute('poster', '/cover/9');
  expect(screen.queryByText(en.shelf.playbackPreparing)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it.each(['ready', 'original'])('plays at once when the preview says %s', async (state) => {
  fetchMock.mockResolvedValue(answer(state));
  const { container } = show();
  await vi.waitFor(() =>
    expect(container.querySelector('video')).toHaveAttribute('src', '/preview/9'),
  );
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('still tries to play when the first check fails', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  const { container } = show();
  await vi.waitFor(() =>
    expect(container.querySelector('video')).toHaveAttribute('src', '/preview/9'),
  );
});

it('keeps waiting through a dropped check instead of playing a video that cannot play yet', async () => {
  fetchMock
    .mockResolvedValueOnce(answer('pending', 10))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(answer('ready'));
  const { container } = show();
  expect(await screen.findByRole('progressbar')).toHaveAttribute('value', '10');
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(container.querySelector('video')).toBeNull();
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(container.querySelector('video')).toHaveAttribute('src', '/preview/9');
});

it('stops checking once the viewer moves on', async () => {
  fetchMock.mockResolvedValue(answer('pending', 5));
  const { unmount } = show();
  await screen.findByRole('progressbar');
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(fetchMock).toHaveBeenCalledOnce();
  expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);
});

it('says so in French too', async () => {
  fetchMock.mockResolvedValue(answer('pending', 7));
  show(clip, 'fr');
  expect(
    await screen.findByText('Préparation de la vidéo pour la lecture · 7 %'),
  ).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAccessibleName(fr.shelf.playbackPreparing);
});

it('plays a video without a preview link straight from its original, unchecked', () => {
  const { container } = show({ ...clip, links: { ...clip.links, preview: null } });
  expect(container.querySelector('video')).toHaveAttribute('src', '/raw/9.mov');
  expect(fetchMock).not.toHaveBeenCalled();
});

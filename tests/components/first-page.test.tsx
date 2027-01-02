// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FileThumbnail } from '@/components/shelf/FilePreview';
import type { MediaDisplayFile } from '@/types/library';

let comeIntoView: (visible: boolean) => void;
const disconnect = vi.fn();
const fetchMock = vi.fn();
beforeEach(() => {
  comeIntoView = undefined!;
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = vi.fn();
      disconnect = disconnect;
      constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
        comeIntoView = (isIntersecting) => act(() => notify([{ isIntersecting }]));
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const file = (
  name: string,
  mime: string,
  links: Partial<MediaDisplayFile['links']> = {},
): MediaDisplayFile => ({
  id: '1',
  name,
  mime,
  kind: 'document',
  size: '1',
  createdAt: '2026-01-01',
  links: {
    original: '/raw/1',
    download: '/dl/1',
    thumbnail: null,
    poster: null,
    preview: null,
    live: null,
    ...links,
  },
});
const note = file('Notes.txt', 'text/plain');
const answer = (body: BodyInit, status = 206) => new Response(body, { status });

it('shows the first page of a PDF, or its plain sheet when there is none', () => {
  const pdf = file('Sheet.pdf', 'application/pdf', { thumbnail: '/thumb/1' });
  const { container } = render(<FileThumbnail file={pdf} />);
  const page = container.querySelector('.first-page-sheet > img')!;
  expect(page).toHaveAttribute('src', '/thumb/1');
  expect(container.querySelector('.thumbnail-loading')).toBeInTheDocument();
  fireEvent.load(page);
  expect(container.querySelector('.thumbnail-loading')).not.toBeInTheDocument();
  fireEvent.error(page);
  expect(container.querySelector('.first-page')).not.toBeInTheDocument();
  expect(container.querySelector('.file-art-paper')).toHaveTextContent('PDF');
});

it('reads only the start of a text file, once its tile comes near the screen', async () => {
  // The cut falls in the middle of the é, which is left out rather than shown as broken.
  const bytes = new TextEncoder().encode('\r\nPacking list\r\n\r\n- Café');
  fetchMock.mockResolvedValue(answer(bytes.slice(0, -1)));
  const { container } = render(<FileThumbnail file={note} />);
  expect(container.querySelector('.first-page-text')).toBeEmptyDOMElement();
  comeIntoView(false);
  expect(fetchMock).not.toHaveBeenCalled();
  comeIntoView(true);
  await waitFor(() =>
    expect(container.querySelector('.first-page-text')?.textContent).toBe('Packing list\n\n- Caf'),
  );
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    '/raw/1',
    expect.objectContaining({ headers: { Range: 'bytes=0-1023' } }),
  );
  expect(disconnect).toHaveBeenCalled();
});

it('shows the first lines of a JSON file, but not in the small lists', async () => {
  const data = { ...file('data.json', 'application/json'), kind: 'other' as const };
  fetchMock.mockResolvedValue(answer('{ "a": 1 }'));
  const { container, rerender } = render(<FileThumbnail file={data} />);
  comeIntoView(true);
  await waitFor(() =>
    expect(container.querySelector('.first-page-text')?.textContent).toBe('{ "a": 1 }'),
  );
  rerender(<FileThumbnail file={data} compact />);
  expect(container.querySelector('.file-art-paper')).toHaveTextContent('JSON');
});

it('keeps long files and long lines to what fits on the page', async () => {
  fetchMock.mockResolvedValue(answer(`${'a'.repeat(200)}\n${'line\n'.repeat(40)}`));
  const { container } = render(<FileThumbnail file={note} />);
  comeIntoView(true);
  await waitFor(() =>
    expect(container.querySelector('.first-page-text')).not.toBeEmptyDOMElement(),
  );
  const lines = container.querySelector('.first-page-text')!.textContent!.split('\n');
  expect(lines).toHaveLength(16);
  expect(lines[0]).toHaveLength(60);
});

it.each([
  ['is empty', () => Promise.resolve(answer('', 416))],
  ['holds only blank lines', () => Promise.resolve(answer('\n \n'))],
  ['is not text', () => Promise.resolve(answer(new Uint8Array([65, 0, 66])))],
  ['is in another encoding', () => Promise.resolve(answer(new Uint8Array([0xe9, 0x20, 0x41])))],
  ['would arrive whole', () => Promise.resolve(answer('Everything', 200))],
  ['cannot be loaded', () => Promise.reject(new TypeError('Failed to fetch'))],
])('keeps the plain sheet for a text file that %s', async (_case, respond) => {
  fetchMock.mockImplementation(respond);
  const { container } = render(<FileThumbnail file={note} />);
  comeIntoView(true);
  await waitFor(() => expect(container.querySelector('.file-art-paper')).toHaveTextContent('TXT'));
  expect(container.querySelector('.first-page')).not.toBeInTheDocument();
});

it('shows the lines that came with the page at once, and keeps them after a refresh', () => {
  const { container, rerender } = render(
    <FileThumbnail file={{ ...note, textStart: 'Packing list' }} />,
  );
  expect(container.querySelector('.first-page-text')).toHaveTextContent('Packing list');
  // The list asks for its files again once the page runs, and that answer has no lines.
  rerender(<FileThumbnail file={{ ...note }} />);
  expect(container.querySelector('.first-page-text')).toHaveTextContent('Packing list');
  expect(comeIntoView).toBeUndefined();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('keeps the plain sheet without asking when the page found nothing to show', () => {
  const { container } = render(<FileThumbnail file={{ ...note, textStart: '' }} />);
  expect(container.querySelector('.file-art-paper')).toHaveTextContent('TXT');
  expect(comeIntoView).toBeUndefined();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('stops reading when the tile goes away', async () => {
  let answerLate!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((resolve) => (answerLate = resolve)));
  const { unmount } = render(<FileThumbnail file={note} />);
  comeIntoView(true);
  const { signal } = fetchMock.mock.calls[0][1] as { signal: AbortSignal };
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => answerLate(answer('Too late')));
  expect(screen.queryByText('Too late')).not.toBeInTheDocument();
});

it('asks for nothing where the page would not show', () => {
  // A visitor who may not download can't read the file either.
  const { container, rerender } = render(
    <FileThumbnail file={file('Notes.txt', 'text/plain', { download: null })} />,
  );
  expect(container.querySelector('.file-art-paper')).toHaveTextContent('TXT');
  // The small lists.
  rerender(<FileThumbnail file={note} compact />);
  expect(container.querySelector('.file-art-paper')).toBeInTheDocument();
  rerender(
    <FileThumbnail
      file={file('Sheet.pdf', 'application/pdf', { thumbnail: '/thumb/1' })}
      compact
    />,
  );
  expect(container.querySelector('img')).not.toBeInTheDocument();
  expect(container.querySelector('.file-art-paper')).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { FilePreview } from '@/components/shelf/FilePreview';
import { SwipeMedia } from '@/components/shelf/viewer/SwipeMedia';
import type { MediaDisplayFile } from '@/types/library';

let reachEnd: (visible?: boolean) => void;
const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
      constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
        reachEnd = (isIntersecting = true) => act(() => notify([{ isIntersecting }]));
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const note = (id = '1', mime = 'text/plain'): MediaDisplayFile => ({
  id,
  name: 'Notes.txt',
  mime,
  kind: 'document',
  size: '12',
  createdAt: '2026-01-01',
  links: {
    original: `/raw/${id}`,
    download: null,
    thumbnail: null,
    poster: null,
    preview: `/preview/${id}`,
    live: null,
  },
});
/** One piece of a file of `size` bytes, starting at `start`. */
const piece = (text: string, start: number, size: number) =>
  new Response(text, {
    status: 206,
    headers: { 'Content-Range': `bytes ${start}-${start + text.length - 1}/${size}` },
  });
const withMessages = (children: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    {children}
  </NextIntlClientProvider>
);

it('shows a text file, even where it cannot be downloaded', async () => {
  fetchMock.mockResolvedValue(piece('<b>Packing</b>', 0, 14));
  const onReady = vi.fn();
  const { container } = render(
    withMessages(<FilePreview file={note('1', 'text/html')} onReady={onReady} />),
  );
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
  const page = await screen.findByRole('region', { name: 'Notes.txt' });
  // An HTML file shows its source.
  expect(page).toHaveTextContent('<b>Packing</b>');
  expect(page).toHaveAttribute('tabindex', '0');
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(container.querySelector('object, .text-preview-end')).not.toBeInTheDocument();
  expect(fetchMock.mock.calls[0][0]).toBe('/preview/1');
  expect(onReady).toHaveBeenCalled();
});

it('shows XML and the source of a page in colors', async () => {
  const saved = '<?xml version="1.0"?>\n<a id="1" b=\'2\'>say "hi" x=1<br/></a><!-- end';
  fetchMock.mockResolvedValue(piece(saved, 0, saved.length));
  const file = { ...note('1', 'application/xml'), kind: 'other' as const };
  const { container } = render(withMessages(<FilePreview file={file} />));
  await screen.findByText('"1"');
  expect(container.querySelector('.text-preview')?.textContent).toBe(saved);
  const words = [...container.querySelectorAll('.text-preview-piece span')];
  expect(words.map((word) => [word.className, word.textContent])).toEqual([
    ['code-quiet', '<?xml version="1.0"?>'],
    ['code-key', '<a'],
    ['code-literal', 'id'],
    ['code-text', '"1"'],
    ['code-literal', 'b'],
    ['code-text', "'2'"],
    ['code-key', '>'],
    ['code-key', '<br'],
    ['code-key', '/>'],
    ['code-key', '</a'],
    ['code-key', '>'],
    ['code-quiet', '<!-- end'],
  ]);
});

it('shows Markdown as a page', async () => {
  fetchMock.mockResolvedValue(piece('# Packing\n\n- Socks', 0, 18));
  render(withMessages(<FilePreview file={note('1', 'text/markdown')} />));
  expect(await screen.findByRole('heading', { name: 'Packing' })).toBeInTheDocument();
  expect(screen.getByRole('listitem')).toHaveTextContent('Socks');
});

it('folds the lists and objects of a JSON file, with one Tab stop for all of them', async () => {
  const saved = '{"a":[1],"b":{"c":[2]}}';
  fetchMock.mockResolvedValue(piece(saved, 0, saved.length));
  const file = { ...note('1', 'application/json'), kind: 'other' as const };
  const { container } = render(withMessages(<FilePreview file={file} />));
  await screen.findByText('"a"');
  const [whole, a, b, c] = container.querySelectorAll('summary');
  expect([whole, a, b, c].map((line) => line.tabIndex)).toEqual([0, -1, -1, -1]);
  expect(b.parentElement).toHaveAttribute('open');
  document.getSelection()!.selectAllChildren(b);
  fireEvent.click(b);
  expect(b.parentElement).toHaveAttribute('open');
  document.getSelection()!.removeAllRanges();
  fireEvent.click(b);
  expect(b.parentElement).not.toHaveAttribute('open');
  whole.focus();
  fireEvent.keyDown(whole, { key: 'ArrowDown' });
  expect(a).toHaveFocus();
  fireEvent.keyDown(a, { key: 'ArrowDown' });
  expect(b).toHaveFocus();
  // What is folded away is passed over, and the last one stays.
  fireEvent.keyDown(b, { key: 'ArrowDown' });
  expect(b).toHaveFocus();
  fireEvent.keyDown(b, { key: 'Enter' });
  fireEvent.keyDown(b, { key: 'ArrowUp' });
  expect(a).toHaveFocus();
});

it('shows JSON in colors, with each value on its own line', async () => {
  const saved = '{"a\\"b":-1.5e3,"c":["x: 1",true,null]}';
  fetchMock.mockResolvedValue(piece(saved, 0, saved.length));
  const file = { ...note('1', 'application/json'), kind: 'other' as const };
  const { container } = render(withMessages(<FilePreview file={file} />));
  await screen.findByText('true');
  // A line that opens a section is a block of its own, so no line break follows it.
  expect(container.querySelector('.text-preview')?.textContent).toBe(
    '{  "a\\"b": -1.5e3,\n  "c": [    "x: 1",\n    true,\n    null\n  ]\n}',
  );
  const words = [...container.querySelectorAll('.text-preview-piece span')];
  expect(words.map((word) => [word.className, word.textContent])).toEqual([
    ['code-key', '"a\\"b"'],
    ['code-literal', '-1.5e3'],
    ['code-key', '"c"'],
    ['code-text', '"x: 1"'],
    ['code-flag', 'true'],
    ['code-quiet', 'null'],
  ]);
});

it('says there is no preview when the file cannot be read', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 416 }));
  render(withMessages(<FilePreview file={note()} />));
  expect(await screen.findByText('No preview available.')).toBeInTheDocument();
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});

it('loads more near the end, and keeps the text when that fails until it is tried again', async () => {
  fetchMock.mockResolvedValueOnce(piece('First\n', 0, 12));
  render(withMessages(<FilePreview file={note()} />));
  await screen.findByText('First');
  reachEnd(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  reachEnd();
  expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  expect(screen.getByText('First')).toBeInTheDocument();
  fetchMock.mockResolvedValueOnce(piece('Second', 6, 12));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Second')).toBeInTheDocument();
  expect(fetchMock.mock.calls[2][1].headers.Range).toMatch(/^bytes=6-/);
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

it.each(['answers', 'fails'])(
  'drops the previous file when its reading %s late',
  async (ending) => {
    let settle!: { resolve: (response: Response) => void; reject: (error: Error) => void };
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve, reject) => (settle = { resolve, reject })),
    );
    const { rerender } = render(withMessages(<FilePreview file={note('1')} />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const { signal } = fetchMock.mock.calls[0][1] as { signal: AbortSignal };
    fetchMock.mockResolvedValueOnce(piece('Second file', 0, 11));
    rerender(withMessages(<FilePreview file={note('2')} />));
    expect(signal.aborted).toBe(true);
    await act(async () =>
      ending === 'fails'
        ? settle.reject(new Error('Aborted'))
        : settle.resolve(piece('Late', 0, 4)),
    );
    expect(await screen.findByText('Second file')).toBeInTheDocument();
    expect(screen.queryByText('Late')).not.toBeInTheDocument();
    expect(screen.queryByText('No preview available.')).not.toBeInTheDocument();
  },
);

it('swipes to the next file, but not while selecting text', async () => {
  fetchMock.mockResolvedValue(piece('Some words', 0, 10));
  HTMLElement.prototype.setPointerCapture = vi.fn();
  const navigate = vi.fn();
  render(withMessages(<SwipeMedia file={note()} onNavigate={navigate} />));
  const text = await screen.findByText('Some words');
  const swipe = () => {
    fireEvent.pointerDown(text, { button: 0, pointerId: 1, clientX: 200, clientY: 10 });
    fireEvent.pointerUp(text, { pointerId: 1, clientX: 50, clientY: 10 });
  };
  document.getSelection()!.selectAllChildren(text);
  swipe();
  expect(navigate).not.toHaveBeenCalled();
  document.getSelection()!.removeAllRanges();
  swipe();
  expect(navigate).toHaveBeenCalledExactlyOnceWith(1);
});

it('swipes from a line that folds too, and leaves its tap alone', async () => {
  fetchMock.mockResolvedValue(piece('{"a":1}', 0, 7));
  const capture = (HTMLElement.prototype.setPointerCapture = vi.fn());
  const navigate = vi.fn();
  const file = { ...note('1', 'application/json'), kind: 'other' as const };
  const { container } = render(withMessages(<SwipeMedia file={file} onNavigate={navigate} />));
  fireEvent.pointerDown(await screen.findByText('"a"'), { button: 0, pointerId: 1, clientX: 200 });
  expect(capture).toHaveBeenCalledOnce();
  fireEvent.pointerCancel(container.querySelector('.text-preview')!);
  const line = container.querySelector('summary')!;
  fireEvent.pointerDown(line, { button: 0, pointerId: 2, clientX: 200, clientY: 10 });
  expect(capture).toHaveBeenCalledOnce();
  fireEvent.pointerUp(line, { pointerId: 2, clientX: 50, clientY: 10 });
  expect(navigate).toHaveBeenCalledExactlyOnceWith(1);
});

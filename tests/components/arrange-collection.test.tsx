// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import type { LibraryFile } from '@/types/library';

const uploads = vi.hoisted(() => ({
  revision: 0,
  importRun: { holdRefresh: () => () => {} },
  readOnly: false,
  dragging: false,
  choose: vi.fn(),
  notify: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@/components/shelf/ShelfUploads', () => ({ useShelfUploads: () => uploads }));
vi.mock('@/lib/config/library', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config/library')>()),
  FILE_IDS_PER_REQUEST: 10,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { Library } from '@/components/shelf/Library';

const file = (id: number): LibraryFile => ({
  id: String(id),
  name: `Photo ${id}.jpg`,
  mime: 'image/jpeg',
  size: '10',
  createdAt: '2026-01-01',
  timelineAt: '2026-01-02T10:30:00.000Z',
  kind: 'image',
  favorite: false,
  shared: false,
  passwordProtected: false,
  expiresAt: null,
  collections: ['3'],
  links: {
    original: `/raw/${id}`,
    download: `/dl/${id}`,
    thumbnail: null,
    poster: null,
    preview: null,
    live: null,
    share: `/s/${id}`,
  },
});
// A small server: a collection of files in order, which moves and resets really change.
const byDate = [1, 2, 3, 4, 5];
let server: { ids: number[]; arranged: boolean; hasMore: boolean };
let failMove: (call: number) => boolean;
const request = vi.fn();
const moves = () =>
  request.mock.calls
    .filter(([url, options]) => url.endsWith('/order') && options?.method === 'POST')
    .map(([, options]) => JSON.parse(options.body));
const listed = () =>
  request.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith('/api/v1/medias?'))
    .map((url) => new URLSearchParams(url.split('?')[1]));

function answer(url: string, options: RequestInit = {}) {
  if (url.endsWith('/order')) {
    if (options.method === 'DELETE') {
      server = { ...server, ids: byDate, arranged: false };
      return Response.json({});
    }
    if (failMove(moves().length)) return Response.json({ code: 'requestFailed' }, { status: 500 });
    server.arranged = true;
    return Response.json({});
  }
  if (url.startsWith('/api/v1/medias?')) {
    const params = new URLSearchParams(url.split('?')[1]);
    const order = params.get('order');
    const q = params.get('q') ?? '';
    const ids = order === 'newest' || order === 'oldest' ? byDate : server.ids;
    const files = ids.map(file).filter((item) => item.name.includes(q));
    return Response.json({
      files,
      page: 1,
      total: files.length,
      hasMore: server.hasMore,
      arranged: server.arranged,
      // As the server does: months only for files that are by date.
      ...((order ? order !== 'custom' : !server.arranged) && {
        months: [{ month: '2026-01', count: files.length }],
      }),
    });
  }
  return Response.json({
    collection: { id: '3', name: 'Trip', count: 5, previews: [], shared: false },
  });
}
const tree = (props: React.ComponentProps<typeof Library> = { collectionId: '3' }) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <Library {...props} />
  </NextIntlClientProvider>
);
const shown = () =>
  Array.from(document.querySelectorAll('.library-gallery .picture')).map((tile) =>
    Number(tile.getAttribute('data-motion-key')),
  );
const bar = () => within(document.querySelector<HTMLElement>('.selection-bar')!);
async function select(...ids: number[]) {
  for (const id of ids)
    fireEvent.click(await screen.findByRole('checkbox', { name: `Select Photo ${id}.jpg` }));
}
const startMove = () => fireEvent.click(bar().getByRole('button', { name: 'Move' }));
const tile = (id: number) => screen.getByRole('button', { name: `Place before Photo ${id}.jpg` });
const months = () => screen.queryByRole('heading', { name: /^January 2026/ });
async function sortBy(name: string, role: 'menuitem' | 'menuitemradio' = 'menuitemradio') {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /^Sort files/ }));
  await user.click(await screen.findByRole(role, { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  uploads.revision = 0;
  server = { ids: [...byDate], arranged: false, hasMore: false };
  failMove = () => false;
  vi.stubGlobal('fetch', request);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  request.mockImplementation(async (url: string, options?: RequestInit) => answer(url, options));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens by date with months until it is arranged, then in its own order without them', async () => {
  const view = render(tree());
  await waitFor(() => expect(months()).toBeInTheDocument());
  expect(
    screen.getByRole('button', { name: 'Sort files: Date, newest first' }),
  ).toBeInTheDocument();
  // The collection decides: no order is asked for.
  expect(listed()[0].has('order')).toBe(false);
  view.unmount();

  server = { ids: [3, 1, 2, 4, 5], arranged: true, hasMore: false };
  render(tree());
  await waitFor(() => expect(shown()).toEqual([3, 1, 2, 4, 5]));
  expect(screen.getByRole('button', { name: 'Sort files: My order' })).toBeInTheDocument();
  expect(months()).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Jump to month/ })).not.toBeInTheDocument();

  // Looking at it by date changes nothing.
  await sortBy('Date, newest first');
  await waitFor(() => expect(shown()).toEqual(byDate));
  expect(months()).toBeInTheDocument();
  expect(moves()).toEqual([]);
});

it('offers neither a move nor its own order outside a collection', async () => {
  render(tree({}));
  await select(1);
  expect(bar().queryByRole('button', { name: 'Move' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^Sort files/ }));
  await screen.findAllByRole('menuitemradio');
  expect(screen.queryByRole('menuitemradio', { name: 'My order' })).not.toBeInTheDocument();
});

it('moves a selection before the chosen file, in the order on screen', async () => {
  render(tree());
  await select(5, 3);
  startMove();
  expect(screen.getByText('Moving 2 files')).toBeInTheDocument();
  expect(bar().getByRole('button', { name: 'Start' })).toHaveFocus();
  // Only places are left to choose: nothing to select, favorite or open.
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(tile(3)).toBeDisabled();
  await waitFor(() => expect(listed().at(-1)!.get('order')).toBe('custom'));
  await waitFor(() =>
    expect(document.querySelector('.gallery')).toHaveAttribute('aria-busy', 'false'),
  );
  fireEvent.click(tile(2));
  await waitFor(() => expect(shown()).toEqual([1, 3, 5, 2, 4]));
  expect(moves()).toEqual([{ ids: ['3', '5'], before: '2' }]);
  expect(uploads.notify).toHaveBeenCalledWith('2 files moved');
  // Everything needed was on screen, so nothing is loaded again.
  expect(uploads.refresh).not.toHaveBeenCalled();
  await waitFor(() => expect(document.querySelector('.selection-bar')).toBeNull());
  expect(screen.getAllByRole('checkbox').every((box) => !(box as HTMLInputElement).checked)).toBe(
    true,
  );
});

it.each([
  ['Start', 'start', [4, 1, 2, 3, 5]],
  ['End', 'end', [1, 2, 3, 5, 4]],
])('moves to the %s', async (name, to, result) => {
  server.arranged = true;
  render(tree());
  await select(4);
  startMove();
  fireEvent.click(bar().getByRole('button', { name }));
  await waitFor(() => expect(shown()).toEqual(result));
  expect(moves()).toEqual([{ ids: ['4'], to }]);
});

it('loads the list again when the end is not on screen yet', async () => {
  server = { ids: byDate, arranged: true, hasMore: true };
  render(tree());
  await select(1);
  startMove();
  fireEvent.click(bar().getByRole('button', { name: 'End' }));
  await waitFor(() => expect(uploads.refresh).toHaveBeenCalledTimes(1));
  expect(shown()).toEqual(byDate);
});

it('keeps files found by a search while the search is cleared', async () => {
  server.arranged = true;
  render(tree());
  await screen.findByRole('checkbox', { name: 'Select Photo 1.jpg' });
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'Photo 4' } });
  await waitFor(() => expect(shown()).toEqual([4]));
  await select(4);
  startMove();
  await waitFor(() => expect(shown()).toEqual(byDate));
  expect(search).toHaveValue('');
  expect(screen.getByText('Moving 1 file')).toBeInTheDocument();
  fireEvent.click(tile(1));
  await waitFor(() => expect(shown()).toEqual([4, 1, 2, 3, 5]));
});

it.each([
  ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
  ['the button', () => fireEvent.click(bar().getByRole('button', { name: 'Cancel' }))],
])('gives the selection back when cancelled with %s', async (_name, leave) => {
  server.arranged = true;
  render(tree());
  await select(2, 3);
  startMove();
  leave();
  expect(await screen.findByText('2 selected')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Select Photo 2.jpg' })).toBeChecked();
  expect(moves()).toEqual([]);
});

it('stops choosing a place when another order is picked', async () => {
  server.arranged = true;
  render(tree());
  await select(2);
  startMove();
  await sortBy('Date, oldest first');
  expect(screen.queryByText('Moving 1 file')).not.toBeInTheDocument();
  await waitFor(() => expect(listed().at(-1)!.get('order')).toBe('oldest'));
});

it('sends one move at a time and keeps the files waiting after a failure', async () => {
  server.arranged = true;
  failMove = (call) => call === 1;
  render(tree());
  await select(5);
  startMove();
  fireEvent.click(tile(1));
  fireEvent.click(tile(2));
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() =>
    expect(uploads.notify).toHaveBeenCalledWith(en.shelf.requestFailed, 'danger'),
  );
  expect(moves()).toHaveLength(1);
  expect(shown()).toEqual(byDate);
  expect(screen.getByText('Moving 1 file')).toBeInTheDocument();
  fireEvent.click(tile(1));
  await waitFor(() => expect(shown()).toEqual([5, 1, 2, 3, 4]));
});

it('moves many files in parts that keep their order, and finishes after a failed part', async () => {
  server = { ids: Array.from({ length: 12 }, (_, i) => i + 1), arranged: true, hasMore: false };
  failMove = (call) => call === 2;
  render(tree());
  await select(12);
  fireEvent.click(screen.getByRole('button', { name: 'Select loaded files' }));
  startMove();
  fireEvent.click(bar().getByRole('button', { name: 'Start' }));
  // The last part goes first, so the first one ends up in front of it.
  await waitFor(() => expect(screen.getByText('Moving 10 files')).toBeInTheDocument());
  expect(moves()[0]).toEqual({ ids: ['11', '12'], to: 'start' });
  expect(uploads.refresh).toHaveBeenCalledTimes(1);
  fireEvent.click(bar().getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(moves()).toHaveLength(3));
  expect(moves()[2].ids).toHaveLength(10);
  expect(moves()[2].ids[0]).toBe('1');
});

it('goes back to date order only after confirmation, and keeps a failure retryable', async () => {
  server = { ids: [3, 1, 2, 4, 5], arranged: true, hasMore: false };
  const view = render(tree());
  await waitFor(() => expect(shown()).toEqual([3, 1, 2, 4, 5]));
  await sortBy('Back to date order', 'menuitem');
  const dialog = within(await screen.findByRole('dialog', { name: 'Go back to date order?' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(server.arranged).toBe(true);

  await sortBy('Back to date order', 'menuitem');
  request.mockResolvedValueOnce(Response.json({ code: 'requestFailed' }, { status: 500 }));
  const confirm = await screen.findByRole('button', { name: 'Back to date order' });
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(uploads.notify).toHaveBeenCalledWith(en.shelf.requestFailed, 'danger'),
  );
  uploads.refresh.mockImplementationOnce(() => {
    uploads.revision += 1;
  });
  fireEvent.click(confirm);
  await waitFor(() => expect(uploads.refresh).toHaveBeenCalled());
  view.rerender(tree());
  await waitFor(() => expect(shown()).toEqual(byDate));
  expect(months()).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sort files: Date, newest first' }));
  await screen.findAllByRole('menuitemradio');
  expect(screen.queryByRole('menuitem', { name: 'Back to date order' })).not.toBeInTheDocument();
});

it('drags tiles only where every file of its own order is listed', async () => {
  const draggable = () => document.querySelector('.tile-drop-line') !== null;
  render(tree());
  await waitFor(() => expect(shown()).toEqual(byDate));
  expect(draggable()).toBe(false);
  await sortBy('My order');
  await waitFor(() => expect(draggable()).toBe(true));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Photo 4' } });
  expect(draggable()).toBe(false);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  expect(draggable()).toBe(true);
  await select(1);
  startMove();
  expect(draggable()).toBe(false);
});

it('saves a dropped tile, keeps the selection, and changes nothing when that fails', async () => {
  server.arranged = true;
  failMove = (call) => call === 1;
  render(tree());
  await select(2);
  const dragToFront = () => {
    const first = document.querySelector<HTMLElement>('.picture')!;
    document.elementFromPoint = () => first;
    const button = screen.getByRole('button', { name: 'Open Photo 5.jpg' });
    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0, clientX: 50, clientY: 0 });
    fireEvent.pointerMove(document, { clientX: 0, clientY: 0 });
    fireEvent.pointerUp(document);
  };
  dragToFront();
  await waitFor(() =>
    expect(uploads.notify).toHaveBeenCalledWith(en.shelf.requestFailed, 'danger'),
  );
  expect(shown()).toEqual(byDate);
  dragToFront();
  await waitFor(() => expect(shown()).toEqual([5, 1, 2, 3, 4]));
  expect(moves().at(-1)).toEqual({ ids: ['5'], before: '1' });
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  // Seeing it land is enough.
  expect(uploads.notify).toHaveBeenCalledTimes(1);
  Reflect.deleteProperty(document, 'elementFromPoint');
});

it('keeps the files waiting for their place while other keys are used or a menu closes', async () => {
  render(tree());
  await select(2);
  startMove();
  const place = () => screen.queryByRole('button', { name: 'Place before Photo 1.jpg' });
  await waitFor(() => expect(place()).toBeInTheDocument());
  fireEvent.keyDown(document.body, { key: 'a' });
  const used = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  used.preventDefault();
  fireEvent(document.body, used);
  expect(place()).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() => expect(place()).not.toBeInTheDocument());
  expect(moves()).toEqual([]);
});

it('loads the list again when a moved file left it meanwhile', async () => {
  const view = render(tree());
  await select(2);
  startMove();
  let finish = (_response: Response) => {};
  const place = await screen.findByRole('button', { name: 'Place before Photo 1.jpg' });
  request.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)));
  fireEvent.click(place);
  // Deleted on another device, and the list is refreshed before the move is answered.
  server.ids = [1, 3, 4, 5];
  uploads.revision = 1;
  view.rerender(tree());
  await waitFor(() => expect(shown()).toEqual([1, 3, 4, 5]));
  finish(Response.json({}));
  await waitFor(() => expect(uploads.refresh).toHaveBeenCalled());
  expect(shown()).toEqual([1, 3, 4, 5]);
});

it('loads more for the slideshow of a collection', async () => {
  server = { ids: [1, 2], arranged: false, hasMore: true };
  render(tree());
  await screen.findByRole('button', { name: 'Open Photo 1.jpg' });
  fireEvent.click(screen.getByRole('button', { name: 'Slideshow' }));
  await waitFor(() => expect(listed().some((query) => query.get('page') === '2')).toBe(true));
});

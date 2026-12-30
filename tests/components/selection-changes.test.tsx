// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import type { LibraryFile } from '@/types/library';

const uploads = vi.hoisted(() => ({
  revision: 0,
  released: vi.fn(),
  importRun: { holdRefresh: vi.fn((): (() => void) => () => uploads.released()) },
  readOnly: false,
  dragging: false,
  choose: vi.fn(),
  notify: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@/components/shelf/ShelfUploads', () => ({ useShelfUploads: () => uploads }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { Library } from '@/components/shelf/Library';

const file = (id: number, favorite = false): LibraryFile => ({
  id: String(id),
  name: `Photo ${id}.jpg`,
  mime: 'image/jpeg',
  size: '10',
  createdAt: '2026-01-01',
  timelineAt: '2026-01-02T10:30:00.000Z',
  kind: 'image',
  favorite,
  shared: false,
  passwordProtected: false,
  expiresAt: null,
  collections: [],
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
const request = vi.fn();
let files: LibraryFile[];
const patches = () =>
  request.mock.calls
    .filter(([url, options]) => url === '/api/v1/medias' && options?.method === 'PATCH')
    .map(([, options]) => JSON.parse(options.body));
const show = (props: React.ComponentProps<typeof Library> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Library {...props} />
    </NextIntlClientProvider>,
  );
const bar = () => within(document.querySelector<HTMLElement>('.selection-bar')!);
async function select(...ids: number[]) {
  for (const id of ids)
    fireEvent.click(await screen.findByRole('checkbox', { name: `Select Photo ${id}.jpg` }));
}
const failure = () => Response.json({ code: 'requestFailed' }, { status: 500 });

beforeEach(() => {
  vi.clearAllMocks();
  files = [file(1), file(2, true), file(3)];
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
  request.mockImplementation(async (_url: string, options: RequestInit = {}) =>
    Response.json(
      options.method === 'PATCH'
        ? { count: 1 }
        : { files, page: 1, total: files.length, hasMore: false },
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps an import from reloading the library under a selection', async () => {
  show();
  await select(1, 2);
  expect(uploads.importRun.holdRefresh).toHaveBeenCalledOnce();
  expect(uploads.released).not.toHaveBeenCalled();
  await select(1);
  expect(uploads.released).not.toHaveBeenCalled();
  await select(2);
  expect(uploads.released).toHaveBeenCalledOnce();
});

it('adds a mixed selection to favorites, then offers to take it out', async () => {
  show();
  await select(1, 2);
  fireEvent.click(bar().getByRole('button', { name: 'Add to favorites' }));
  fireEvent.click(await bar().findByRole('button', { name: 'Remove from favorites' }));
  await bar().findByRole('button', { name: 'Add to favorites' });
  expect(patches()).toEqual([
    { ids: ['1', '2'], favorite: true },
    { ids: ['1', '2'], favorite: false },
  ]);
  expect(screen.getByText('2 selected')).toBeInTheDocument();
});

it('saves once when pressed twice', async () => {
  let finish = (_response: Response) => {};
  show();
  await select(1);
  request.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)));
  const button = bar().getByRole('button', { name: 'Add to favorites' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-busy', 'true');
  await act(async () => finish(Response.json({ count: 1 })));
  expect(patches()).toHaveLength(1);
  expect(bar().getByRole('button', { name: 'Remove from favorites' })).not.toHaveAttribute(
    'aria-busy',
  );
});

it('takes files off the favorites page as they stop being favorites', async () => {
  files = [file(1, true), file(2, true)];
  show({ favorites: true });
  await select(1);
  fireEvent.click(bar().getByRole('button', { name: 'Remove from favorites' }));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Open Photo 1.jpg' })).not.toBeInTheDocument(),
  );
  expect(screen.getByRole('button', { name: 'Open Photo 2.jpg' })).toBeInTheDocument();
  expect(uploads.refresh).toHaveBeenCalledTimes(1);
});

it('works in batches and keeps what a failure left selected', async () => {
  files = Array.from({ length: 201 }, (_, index) => file(index + 1));
  show();
  await select(1);
  fireEvent.click(screen.getByRole('button', { name: 'Select loaded files' }));
  request.mockResolvedValueOnce(Response.json({ count: 200 })).mockResolvedValueOnce(failure());
  fireEvent.click(bar().getByRole('button', { name: 'Add to favorites' }));
  await waitFor(() =>
    expect(uploads.notify).toHaveBeenCalledWith(en.shelf.requestFailed, 'danger'),
  );
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  fireEvent.click(bar().getByRole('button', { name: 'Add to favorites' }));
  await waitFor(() => expect(patches()).toHaveLength(3));
  expect(patches()[2]).toEqual({ ids: ['201'], favorite: true });
});

const openDate = async () => {
  fireEvent.click(bar().getByRole('button', { name: 'Change date' }));
  return within(await screen.findByRole('dialog', { name: 'Change date' }));
};
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

it('moves the selected files to one day', async () => {
  files = [file(1), { ...file(2), timelineAt: '2025-03-04T08:00:00.000Z' }];
  show();
  await select(1, 2);
  const dialog = await openDate();
  expect(dialog.getByText(/They will all get this one/)).toBeInTheDocument();
  expect(dialog.getByRole('textbox', { name: 'Day' })).toHaveValue('2');
  type(dialog.getByRole('textbox', { name: 'Day' }), '4');
  type(dialog.getByRole('textbox', { name: 'Year' }), '1998');
  fireEvent.keyDown(dialog.getByRole('button', { name: 'Month: January' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'July' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(uploads.notify).toHaveBeenCalledWith('2 dates changed'));
  expect(patches()).toEqual([{ ids: ['1', '2'], date: '1998-07-04' }]);
  expect(uploads.refresh).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('asks again for a date that does not exist, without sending it', async () => {
  show();
  await select(1);
  const dialog = await openDate();
  type(dialog.getByRole('textbox', { name: 'Day' }), '32');
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await dialog.findByText(en.shelf.invalidDate)).toBeInTheDocument();
  expect(patches()).toHaveLength(0);
  expect(dialog.getByRole('textbox', { name: 'Day' })).toHaveValue('32');
});

it('goes back to the file’s own date from the open file, then closes it', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Open Photo 1.jpg' }));
  fireEvent.click(screen.getByRole('button', { name: 'Change date' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Change date' }));
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Use the file’s own date' }));
  await waitFor(() =>
    expect(dialog.queryByRole('textbox', { name: 'Day' })).not.toBeInTheDocument(),
  );
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(uploads.notify).toHaveBeenCalledWith('Date changed'));
  expect(patches()).toEqual([{ ids: ['1'], date: null }]);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('continues with the files a failure left, and shows what was already moved', async () => {
  files = Array.from({ length: 201 }, (_, index) => file(index + 1));
  show();
  await select(1);
  fireEvent.click(screen.getByRole('button', { name: 'Select loaded files' }));
  const dialog = await openDate();
  request.mockResolvedValueOnce(Response.json({ count: 200 })).mockResolvedValueOnce(failure());
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await dialog.findByText(en.shelf.requestFailed)).toBeInTheDocument();
  expect(uploads.refresh).toHaveBeenCalledTimes(1);
  expect(uploads.notify).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(uploads.notify).toHaveBeenCalledWith('201 dates changed'));
  expect(patches()[2].ids).toEqual(['201']);
});

it('sends a date once, and keeps the list as it is when the first request fails', async () => {
  show();
  await select(1);
  const dialog = await openDate();
  let fail = (_response: Response) => {};
  request.mockImplementationOnce(() => new Promise<Response>((resolve) => (fail = resolve)));
  const form = dialog.getByRole('button', { name: 'Save' }).closest('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await act(async () => fail(failure()));
  expect(await dialog.findByText(en.shelf.requestFailed)).toBeInTheDocument();
  expect(patches()).toHaveLength(1);
  expect(uploads.refresh).not.toHaveBeenCalled();
});

it('shows a file opened while its favorite is being saved with the new state', async () => {
  show();
  await select(1);
  let finish = (_response: Response) => {};
  request.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)));
  fireEvent.click(bar().getByRole('button', { name: 'Add to favorites' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Photo 1.jpg' }));
  const viewer = within(screen.getByRole('dialog', { name: 'Photo 1.jpg' }));
  expect(viewer.getByRole('button', { name: 'Add to favorites' })).toBeInTheDocument();
  await act(async () => finish(Response.json({ count: 1 })));
  expect(viewer.getByRole('button', { name: 'Remove from favorites' })).toBeInTheDocument();
});

// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import type { LibraryFile } from '@/types/library';

const uploads = vi.hoisted(() => ({
  revision: 0,
  importRun: { holdRefresh: () => () => {} },
  readOnly: false,
  notify: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@/components/shelf/ShelfUploads', () => ({ useShelfUploads: () => uploads }));

import { Collections } from '@/components/shelf/Collections';
import { RecentlyDeleted } from '@/components/shelf/RecentlyDeleted';

const file = (id: number): LibraryFile => ({
  id: String(id),
  name: `Photo ${id}.jpg`,
  mime: 'image/jpeg',
  size: '10',
  createdAt: '2026-01-01',
  timelineAt: '2026-01-01T00:00:00.000Z',
  kind: 'image',
  favorite: false,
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
const changes = () => request.mock.calls.filter(([url]) => url === '/api/v1/medias/deleted');
const show = (node: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {node}
    </NextIntlClientProvider>,
  );
async function select(...ids: number[]) {
  for (const id of ids)
    fireEvent.click(await screen.findByRole('checkbox', { name: `Select Photo ${id}.jpg` }));
}

beforeEach(() => {
  vi.clearAllMocks();
  uploads.readOnly = false;
  files = [file(1), file(2)];
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  request.mockImplementation(async (url: string, options: RequestInit = {}) =>
    Response.json(
      url === '/api/v1/medias/deleted'
        ? { count: JSON.parse(String(options.body)).ids.length }
        : { files, page: 1, total: files.length, hasMore: false },
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('lists only deleted files and says how long they stay', async () => {
  show(<RecentlyDeleted />);
  expect(await screen.findByRole('button', { name: 'Open Photo 1.jpg' })).toBeInTheDocument();
  expect(request.mock.calls[0][0]).toContain('deleted=true');
  expect(screen.getByText(/stay here for 30 days/)).toBeInTheDocument();
});

it('restores the selected files', async () => {
  show(<RecentlyDeleted />);
  await select(1);
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  await waitFor(() => expect(uploads.notify).toHaveBeenCalledWith('File restored'));
  expect(changes()[0][1]).toMatchObject({ method: 'POST', body: '{"ids":["1"]}' });
  expect(screen.queryByRole('button', { name: 'Open Photo 1.jpg' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open Photo 2.jpg' })).toBeInTheDocument();
  expect(uploads.refresh).toHaveBeenCalledTimes(1);
});

it('asks before deleting for good', async () => {
  show(<RecentlyDeleted />);
  await select(1, 2);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete these files for good?' });
  expect(dialog).toHaveTextContent('This can’t be undone.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(changes()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
  );
  await waitFor(() => expect(uploads.notify).toHaveBeenCalledWith('2 files deleted for good'));
  expect(changes()[0][1]).toMatchObject({ method: 'DELETE', body: '{"ids":["1","2"]}' });
  expect(await screen.findByText('Nothing deleted recently')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('works in batches, and keeps what a failure left selected so it can be tried again', async () => {
  files = Array.from({ length: 201 }, (_, index) => file(index + 1));
  show(<RecentlyDeleted />);
  await select(1);
  fireEvent.click(screen.getByRole('button', { name: 'Select loaded files' }));
  request
    .mockResolvedValueOnce(Response.json({ count: 200 }))
    .mockResolvedValueOnce(Response.json({ code: 'requestFailed' }, { status: 500 }));
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  await waitFor(() =>
    expect(uploads.notify).toHaveBeenCalledWith(en.shelf.requestFailed, 'danger'),
  );
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  expect(uploads.refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  await waitFor(() => expect(uploads.notify).toHaveBeenLastCalledWith('File restored'));
  expect(JSON.parse(changes()[2][1].body)).toEqual({ ids: ['201'] });
});

it('opens a deleted file to look at it, with arrow keys and no download', async () => {
  show(<RecentlyDeleted />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Photo 1.jpg' }));
  expect(screen.getByRole('dialog', { name: 'Photo 1.jpg' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /download/i })).not.toBeInTheDocument();
  fireEvent.keyDown(window.document.body, { key: 'ArrowLeft' });
  expect(await screen.findByRole('dialog', { name: 'Photo 2.jpg' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('unselects one file, or all of them', async () => {
  show(<RecentlyDeleted />);
  await select(1, 2);
  expect(screen.getByText('2 selected')).toBeInTheDocument();
  await select(1);
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  await waitFor(() => expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument());
  expect(changes()).toEqual([]);
});

it('keeps asking before deleting when the first try failed', async () => {
  show(<RecentlyDeleted />);
  await select(1);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' });
  request.mockResolvedValueOnce(Response.json({}, { status: 500 }));
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(uploads.notify).toHaveBeenCalledWith(en.shelf.requestFailed, 'danger'),
  );
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.getByText('1 selected')).toBeInTheDocument();
});

it('restores once, however often it is asked', async () => {
  show(<RecentlyDeleted />);
  await select(1);
  const restore = screen.getByRole('button', { name: 'Restore' });
  fireEvent.click(restore);
  fireEvent.click(restore);
  await waitFor(() => expect(uploads.refresh).toHaveBeenCalled());
  expect(changes()).toHaveLength(1);
});

it('loads more deleted files', async () => {
  request.mockImplementation(async (url: string) => {
    const second = url.includes('page=2');
    return Response.json({
      files: [file(second ? 2 : 1)],
      page: second ? 2 : 1,
      total: 2,
      hasMore: !second,
    });
  });
  show(<RecentlyDeleted />);
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  expect(await screen.findByRole('button', { name: 'Open Photo 2.jpg' })).toBeInTheDocument();
});

it('looks at a deleted file on a phone too', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  show(<RecentlyDeleted />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Photo 1.jpg' }));
  const viewer = screen.getByRole('dialog', { name: 'Photo 1.jpg' });
  expect(viewer.querySelector('.mobile-viewer-media')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /download/i })).not.toBeInTheDocument();
});

it('tells a failed load from an empty list', async () => {
  request.mockResolvedValueOnce(Response.json({}, { status: 500 }));
  show(<RecentlyDeleted />);
  expect(await screen.findByRole('alert')).toHaveTextContent(en.shelf.loadFailed);
  expect(screen.queryByText('Nothing deleted recently')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: en.shelf.retry }));
  expect(uploads.refresh).toHaveBeenCalled();
});

it.each([0, 3])('links to it from Collections only while it holds files (%s)', async (count) => {
  show(
    <Collections
      initialCollections={{
        collections: [],
        page: 1,
        total: 0,
        hasMore: false,
        deletedFiles: count,
      }}
    />,
  );
  const link = screen.queryByRole('link', { name: /Recently deleted/ });
  if (count) expect(link).toHaveAttribute('href', '/collections/deleted');
  else expect(link).not.toBeInTheDocument();
});

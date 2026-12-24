// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import type { LibraryFile } from '@/types/library';

const uploads = vi.hoisted(() => ({
  revision: 0,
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

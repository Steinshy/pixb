// @vitest-environment jsdom
import React from 'react';
import { renderToString } from 'react-dom/server';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import type { InitialLibraryData, LibraryFile } from '@/types/library';

const uploads = vi.hoisted(() => ({
  revision: 0,
  importRun: { holdRefresh: () => () => {} },
  readOnly: false,
  choose: vi.fn(),
  notify: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/shelf/ShelfUploads', () => ({ useShelfUploads: () => uploads }));

import { Library } from '@/components/shelf/Library';

const file = (id: number, timelineAt: string): LibraryFile => ({
  id: String(id),
  name: `Photo ${id}.jpg`,
  mime: 'image/jpeg',
  size: '10',
  createdAt: '2026-12-20T00:00:00.000Z',
  timelineAt,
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
const newest = [
  file(1, '2026-12-31T23:59:59.000Z'),
  file(2, '2026-12-01T00:00:00.000Z'),
  file(3, '2026-11-30T23:59:59.000Z'),
];
const older = [file(3, '2026-11-30T23:59:59.000Z'), file(4, '2025-08-02T00:00:00.000Z')];
const months = [
  { month: '2026-12', count: 2 },
  { month: '2026-11', count: 1 },
  { month: '2025-08', count: 1 },
];
const request = vi.fn();
const lists = () =>
  request.mock.calls
    .map(([url]) => new URL(url, 'http://local'))
    .filter(({ pathname }) => pathname === '/api/v1/medias');
const tree = (locale: 'en' | 'fr' = 'en', favorites = false, initialData?: InitialLibraryData) => (
  <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : fr}>
    <Library favorites={favorites} initialData={initialData} />
  </NextIntlClientProvider>
);
const show = (locale?: 'en' | 'fr') => render(tree(locale));
const headings = () =>
  screen
    .queryAllByRole('heading', { level: 2 })
    .filter((heading) => heading.classList.contains('library-month'))
    .map((heading) => heading.firstChild!.textContent);
const heading = (name: string) => screen.findByRole('heading', { level: 2, name });
const sortBy = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: /^Sort files/ }));
  await userEvent.click(await screen.findByRole('menuitemradio', { name }));
};
const openMenu = async () => {
  await userEvent.click(await screen.findByRole('button', { name: /Go to a month/ }));
  return screen.findByRole('menu');
};

beforeEach(() => {
  vi.clearAllMocks();
  uploads.revision = 0;
  for (const name of ['pixb_library_order', 'pixb_favorites_order'])
    document.cookie = `${name}=;path=/;max-age=0`;
  vi.stubGlobal('fetch', request);
  request.mockImplementation(async (address: string) => {
    const url = new URL(address, 'http://local');
    if (url.pathname === '/api/v1/medias/months') return Response.json({ months });
    if (url.searchParams.get('page') === '2')
      return Response.json({
        files: [older[1]],
        page: 2,
        total: 4,
        hasMore: false,
        months: [months[2]],
      });
    if (url.searchParams.get('order') === 'added')
      return Response.json({
        files: [older[1], newest[0], newest[2], newest[1]],
        page: 1,
        total: 4,
        hasMore: false,
      });
    const from = url.searchParams.get('from');
    return Response.json({
      files: from ? older : newest,
      page: 1,
      total: 4,
      hasMore: !from,
      months: from ? months.slice(1) : months.slice(0, 2),
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('puts one heading over each month, and none twice when more files load', async () => {
  show();
  expect(await screen.findByRole('button', { name: 'Open Photo 1.jpg' })).toBeInTheDocument();
  expect(headings()).toEqual(['December 2026', 'November 2026']);
  fireEvent.click(screen.getByRole('button', { name: en.shelf.loadMore }));
  await waitFor(() =>
    expect(headings()).toEqual(['December 2026', 'November 2026', 'August 2025']),
  );
});

it('counts every file of a month, also the ones not loaded yet, and follows a refresh', async () => {
  const page = (count: number, files = newest) =>
    Response.json({
      files,
      page: 1,
      total: 400,
      hasMore: true,
      months: [
        { month: '2026-12', count },
        { month: '2026-11', count: 1 },
      ],
    });
  request.mockResolvedValueOnce(page(312));
  const view = show();
  expect(await heading('December 2026, 312 files')).toHaveTextContent('312');
  expect(await heading('November 2026, 1 file')).toBeInTheDocument();

  // The next page goes on in the same month, and knows its count better.
  request.mockResolvedValueOnce(page(313, [file(5, '2026-11-02T00:00:00.000Z')]));
  fireEvent.click(screen.getByRole('button', { name: en.shelf.loadMore }));
  expect(await heading('December 2026, 313 files')).toBeInTheDocument();
  expect(headings()).toEqual(['December 2026', 'November 2026']);

  request.mockImplementation(async () => page(314));
  uploads.revision = 1;
  view.rerender(tree());
  expect(await heading('December 2026, 314 files')).toBeInTheDocument();
});

it('sorts by upload without months, and brings them back with the order by date', async () => {
  show();
  await heading('December 2026, 2 files');
  // Until the files in the new order are there, the months still fit the ones on screen.
  let answer = (_response: Response) => {};
  request.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
  await sortBy('Recently added');
  expect(headings()).toEqual(['December 2026', 'November 2026']);
  answer(Response.json({ files: [older[1], newest[0]], page: 1, total: 4, hasMore: false }));
  await waitFor(() => expect(headings()).toEqual([]));
  expect(lists().at(-1)!.searchParams.get('order')).toBe('added');
  const opened = screen.getAllByRole('button', { name: /^Open Photo/ });
  expect(opened[0]).toHaveAccessibleName('Open Photo 4.jpg');
  expect(screen.queryByRole('button', { name: /Go to a month/ })).not.toBeInTheDocument();
  await sortBy('Date, newest first');
  expect(await heading('December 2026, 2 files')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Go to a month/ })).toBeInTheDocument();
});

it('opens the library in the order chosen last, and the favorites in their own', async () => {
  const view = show();
  await heading('December 2026, 2 files');
  await sortBy('Recently added');
  await waitFor(() => expect(headings()).toEqual([]));
  view.unmount();

  request.mockClear();
  const again = show();
  await screen.findByRole('button', { name: 'Open Photo 4.jpg' });
  expect(lists().map(({ searchParams }) => searchParams.get('order'))).toEqual(['added']);
  expect(screen.getByRole('button', { name: 'Sort files: Recently added' })).toBeInTheDocument();
  again.unmount();

  request.mockClear();
  const favorites = render(tree('en', true));
  await screen.findByRole('button', { name: 'Open Photo 1.jpg' });
  expect(lists()[0].searchParams.get('order')).toBe('newest');
  await sortBy('Date, oldest first');
  favorites.unmount();

  request.mockClear();
  show();
  await screen.findByRole('button', { name: 'Open Photo 4.jpg' });
  expect(lists()[0].searchParams.get('order')).toBe('added');
});

it.each(['custom', 'nonsense', ''])(
  'ignores a remembered order that is not offered: "%s"',
  async (order) => {
    document.cookie = `pixb_library_order=${order};path=/`;
    show();
    expect(await heading('December 2026, 2 files')).toBeInTheDocument();
    expect(lists()[0].searchParams.get('order')).toBe('newest');
  },
);

it('keeps the files the server sent in the remembered order, without asking again', async () => {
  document.cookie = 'pixb_library_order=added;path=/';
  const page = { files: [older[1], newest[0]], page: 1, total: 2, hasMore: false };
  const ui = tree('en', false, { page, order: 'added' });
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(ui);
  render(ui, { container, hydrate: true });
  const trigger = await screen.findByRole('button', { name: 'Sort files: Recently added' });
  expect(trigger).toBeInTheDocument();
  expect(headings()).toEqual([]);
  expect(lists()).toEqual([]);
  await sortBy('Date, newest first');
  expect(await heading('December 2026, 2 files')).toBeInTheDocument();
  expect(document.cookie).toContain('pixb_library_order=newest');
});

it('offers the order by upload only in the library', async () => {
  render(tree('en', true));
  await screen.findByRole('button', { name: 'Open Photo 1.jpg' });
  await userEvent.click(screen.getByRole('button', { name: /^Sort files/ }));
  await screen.findByRole('menuitemradio', { name: 'Date, oldest first' });
  expect(screen.queryByRole('menuitemradio', { name: 'Recently added' })).not.toBeInTheDocument();
});

it('writes months in French with a capital', async () => {
  show('fr');
  await waitFor(() => expect(headings()).toEqual(['Décembre 2026', 'Novembre 2026']));
});

it('goes to a month and back, keeping the filters', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Images' }));
  const menu = await openMenu();
  const option = await within(menu).findByRole('menuitemradio', { name: 'November 2026, 1 file' });
  expect(within(menu).getByText('2025')).toBeInTheDocument();
  await userEvent.click(option);
  await waitFor(() => expect(headings()).toEqual(['November 2026', 'August 2025']));
  expect(lists().at(-1)!.searchParams.get('from')).toBe('2026-11');
  expect(lists().at(-1)!.searchParams.get('type')).toBe('image');
  const trigger = screen.getByRole('button', { name: 'Go to a month: November 2026' });
  expect(trigger).toHaveTextContent('November 2026');
  await openMenu();
  await userEvent.click(await screen.findByRole('menuitemradio', { name: 'All dates' }));
  await waitFor(() => expect(lists().at(-1)!.searchParams.has('from')).toBe(false));
});

it('forgets the month when the filters change, since other files may not reach it', async () => {
  show();
  await openMenu();
  await userEvent.click(await screen.findByRole('menuitemradio', { name: 'August 2025, 1 file' }));
  await screen.findByRole('button', { name: 'Go to a month: August 2025' });
  fireEvent.click(screen.getByRole('button', { name: 'Videos' }));
  await waitFor(() => expect(lists().at(-1)!.searchParams.get('type')).toBe('video'));
  expect(lists().at(-1)!.searchParams.has('from')).toBe(false);
  expect(screen.getByRole('button', { name: 'Go to a month: All dates' })).toBeInTheDocument();
});

it('says when the months could not load, and asks again next time', async () => {
  show();
  await screen.findByRole('button', { name: 'Open Photo 1.jpg' });
  request.mockResolvedValueOnce(Response.json({}, { status: 500 }));
  const menu = await openMenu();
  expect(await within(menu).findByRole('alert')).toHaveTextContent(en.shelf.requestFailed);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(
    await within(await openMenu()).findByRole('menuitemradio', { name: 'December 2026, 2 files' }),
  ).toBeInTheDocument();
});

it.each([
  ['the months', () => Response.json({ months })],
  ['a failure', () => Response.json({}, { status: 500 })],
])('forgets %s that arrive after the menu closed', async (_, late) => {
  show();
  await screen.findByRole('button', { name: 'Open Photo 1.jpg' });
  let answer = (_response: Response) => {};
  request.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
  await openMenu();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  answer(late());
  // Asked again, and only the new answer counts.
  request.mockImplementationOnce(async () =>
    Response.json({ months: [{ month: '2024-01', count: 3 }] }),
  );
  const menu = within(await openMenu());
  expect(await menu.findByRole('menuitemradio', { name: 'January 2024, 3 files' })).toBeVisible();
  expect(menu.queryByRole('alert')).not.toBeInTheDocument();
});

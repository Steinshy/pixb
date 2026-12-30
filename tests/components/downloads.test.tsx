// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import type { InitialLibraryData, LibraryCollection, LibraryFile } from '@/types/library';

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
import { RecipientDownloadAll } from '@/components/shelf/RecipientDownloadAll';

const file = (id: string): LibraryFile => ({
  id,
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
const collection: LibraryCollection = {
  id: '3',
  name: 'Trips',
  description: null,
  count: 2,
  cover: null,
  previews: [],
  shared: false,
  shareUrl: null,
  allowDownload: true,
  passwordProtected: false,
  expiresAt: null,
  coverMediaId: null,
};
const page = { files: [file('1'), file('2')], page: 1, hasMore: false, total: 2 };
const request = vi.fn();
let started: string[];

const ready = (missing = 0) =>
  new Response(null, { headers: { 'X-PixB-Missing-Files': String(missing) } });
function show(node: React.ReactNode, locale: 'en' | 'fr' = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : fr}>
      {node}
    </NextIntlClientProvider>,
  );
}
const library = (initialData: InitialLibraryData = { page }) => (
  <Library collectionId={initialData.collection?.id} initialData={initialData} />
);
const heads = () => request.mock.calls.filter(([, options]) => options?.method === 'HEAD');

beforeEach(() => {
  vi.clearAllMocks();
  started = [];
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    started.push(this.getAttribute('href') ?? '');
  });
  request.mockImplementation(async (url: string, options: RequestInit = {}) => {
    if (options.method === 'HEAD') return ready();
    if (url === '/api/v1/medias/download') return Response.json({ url: '/ticket' });
    if (url.startsWith('/api/v1/collections/')) return Response.json({ collection });
    return Response.json(page);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('downloading from the library', () => {
  async function select() {
    for (const id of ['1', '2'])
      fireEvent.click(await screen.findByRole('checkbox', { name: `Select Photo ${id}.jpg` }));
  }
  it('downloads the selection and keeps it selected', async () => {
    show(library());
    await select();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(started).toEqual(['/ticket']));
    const [, options] = request.mock.calls.find(([url]) => url === '/api/v1/medias/download')!;
    expect(JSON.parse(options.body)).toEqual({ ids: ['1', '2'], name: 'PixB files' });
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(uploads.notify).not.toHaveBeenCalled();
  });

  it('names a selection after its collection', async () => {
    show(library({ page, collection }));
    await select();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(started).toEqual(['/ticket']));
    const [, options] = request.mock.calls.find(([url]) => url === '/api/v1/medias/download')!;
    expect(JSON.parse(options.body).name).toBe('Trips');
  });

  it('starts once however often it is pressed, then can be used again', async () => {
    let answer = (_: Response) => {};
    request.mockImplementation((url: string, options: RequestInit = {}) =>
      options.method === 'HEAD'
        ? new Promise<Response>((resolve) => (answer = resolve))
        : Promise.resolve(Response.json(url.includes('/collections/') ? { collection } : page)),
    );
    show(library({ page, collection }));
    const button = await screen.findByRole('button', { name: 'Download all' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
    expect(heads()).toHaveLength(1);
    await act(async () => answer(ready()));
    expect(started).toEqual(['/api/v1/collections/3/download']);
    expect(button).not.toHaveAttribute('aria-busy');
    fireEvent.click(button);
    await waitFor(() => expect(heads()).toHaveLength(2));
  });

  it('says which part is missing, and never starts a download that failed', async () => {
    show(library({ page, collection }));
    const button = await screen.findByRole('button', { name: 'Download all' });
    request.mockResolvedValueOnce(ready(2));
    fireEvent.click(button);
    await waitFor(() =>
      expect(uploads.notify).toHaveBeenCalledWith(
        '2 files couldn’t be read, so they aren’t in the download.',
        'warning',
      ),
    );
    expect(started).toHaveLength(1);
    request.mockResolvedValueOnce(new Response(null, { status: 500 }));
    fireEvent.click(button);
    await waitFor(() =>
      expect(uploads.notify).toHaveBeenLastCalledWith(
        'Something went wrong. Please try again.',
        'danger',
      ),
    );
    expect(started).toHaveLength(1);
    expect(button).not.toHaveAttribute('aria-busy');
  });

  it('has nothing to download from an empty collection', async () => {
    const page = { files: [], page: 1, hasMore: false, total: 0 };
    const empty = { ...collection, count: 0 };
    request.mockImplementation(async (url: string) =>
      Response.json(url.includes('/collections/') ? { collection: empty } : page),
    );
    show(library({ page, collection: empty }));
    const button = await screen.findByRole('button', { name: 'Download all' });
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(button).toBeDisabled();
  });
});

describe('downloading a shared collection', () => {
  it('starts the download', async () => {
    show(<RecipientDownloadAll uid="abc" />);
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    await waitFor(() => expect(started).toEqual(['/c/abc/download']));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('starts one download, however often it is pressed', async () => {
    show(<RecipientDownloadAll uid="abc" />);
    const button = screen.getByRole('button', { name: 'Download all' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(started).toEqual(['/c/abc/download']));
    expect(request).toHaveBeenCalledOnce();
  });

  it('explains a closed link in the visitor’s language, then recovers', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    show(<RecipientDownloadAll uid="abc" />, 'fr');
    const button = screen.getByRole('button', { name: 'Tout télécharger' });
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce téléchargement n’est plus disponible.',
    );
    expect(started).toEqual([]);
    fireEvent.click(button);
    await waitFor(() => expect(started).toEqual(['/c/abc/download']));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('tells the visitor when a file is left out or the connection drops', async () => {
    show(<RecipientDownloadAll uid="abc" />);
    const button = screen.getByRole('button', { name: 'Download all' });
    request.mockResolvedValueOnce(ready(1));
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('1 file couldn’t be read');
    request.mockRejectedValueOnce(new TypeError('offline'));
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong'),
    );
  });
});

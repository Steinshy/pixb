// @vitest-environment jsdom
import React from 'react';
import { renderToString } from 'react-dom/server';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { CollectionPage, LibraryCollection, LibraryFile } from '@/types/library';
const state = vi.hoisted(() => ({
  api: vi.fn(),
  readOnly: false,
  choose: vi.fn(),
  notify: vi.fn(),
  refresh: vi.fn(),
  revision: 0,
  releaseRefresh: vi.fn(),
  importRun: { holdRefresh: vi.fn() },
  push: vi.fn(),
  filesPerRequest: undefined as number | undefined,
}));
vi.mock('@/lib/config/library', async (importOriginal) => {
  const config = await importOriginal<typeof import('@/lib/config/library')>();
  return {
    ...config,
    get FILE_IDS_PER_REQUEST() {
      return state.filesPerRequest ?? config.FILE_IDS_PER_REQUEST;
    },
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push }) }));
vi.mock('next/link', () => ({
  default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('@/components/shelf/api', () => ({
  shelfApi: state.api,
  ShelfApiError: class extends Error {
    constructor(
      public code: string,
      public status: number,
    ) {
      super(code);
    }
  },
}));
vi.mock('@/components/shelf/ShelfUploads', () => ({
  useShelfUploads: () => ({
    revision: state.revision,
    importRun: state.importRun,
    readOnly: state.readOnly,
    choose: state.choose,
    notify: state.notify,
    refresh: state.refresh,
  }),
}));
import { Library } from '@/components/shelf/Library';
import { Collections } from '@/components/shelf/Collections';
import { ShelfApiError } from '@/components/shelf/api';
const file: LibraryFile = {
  id: '1',
  name: 'Quiet afternoon.png',
  mime: 'image/png',
  size: '100',
  createdAt: '2026-01-01',
  timelineAt: '2026-01-01T00:00:00.000Z',
  kind: 'image',
  favorite: false,
  shared: false,
  passwordProtected: false,
  expiresAt: null,
  collections: [],
  links: {
    original: '/raw/id',
    download: '/dl/id',
    thumbnail: '/thumb/id',
    poster: null,
    preview: null,
    live: null,
    share: '/s/id',
  },
};
const collection: LibraryCollection = {
  id: '3',
  name: 'Quiet things',
  description: null,
  count: 0,
  cover: null,
  previews: [],
  shared: false,
  shareUrl: null,
  allowDownload: true,
  passwordProtected: false,
  expiresAt: null,
  coverMediaId: null,
};
const isCollectionList = (url: string) => url.startsWith('/api/v1/collections?');
const collectionPage = (collections: unknown[], extra: Partial<CollectionPage> = {}) => ({
  collections,
  total: collections.length,
  page: 1,
  hasMore: false,
  ...extra,
});
function tree(props: React.ComponentProps<typeof Library> = {}) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <Library {...props} />
    </NextIntlClientProvider>
  );
}
function hydrate(element: React.ReactElement) {
  const container = document.createElement('div');
  container.innerHTML = renderToString(element);
  document.body.append(container);
  return render(element, { container, hydrate: true });
}
beforeEach(() => {
  document.cookie = 'pixb_library_order=;path=/;max-age=0';
  vi.clearAllMocks();
  state.readOnly = false;
  state.revision = 0;
  state.filesPerRequest = undefined;
  state.importRun.holdRefresh.mockReturnValue(state.releaseRefresh);
  state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
    if (isCollectionList(url)) return collectionPage([collection]);
    if (url === '/api/v1/collections/3' && !options.method) return { collection };
    if (url === '/api/v1/collections/3' && options.method === 'PATCH') {
      const body = JSON.parse(String(options.body));
      return { collection: { id: '3', name: body.name, description: body.description || null } };
    }
    if (url === '/api/v1/collections/3/share') {
      const shared = options.method !== 'DELETE';
      return {
        collection: {
          ...collection,
          shared,
          shareUrl: shared ? '/c/collection-id' : null,
        },
        shareUrl: shared ? 'http://local/c/collection-id' : null,
      };
    }
    if (options.method === 'PATCH')
      return { file: { ...file, ...JSON.parse(String(options.body)) } };
    if (url.endsWith('/share'))
      return { file: { ...file, shared: true }, shareUrl: 'http://local/s/id' };
    return { files: [file], page: 1, hasMore: false, total: 1 };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('new library interactions', () => {
  it.each([
    [0, true],
    [40, true],
    [40, false],
  ])('reconciles the viewer after refreshing file %s (still there: %s)', async (index, kept) => {
    const files = Array.from({ length: 41 }, (_, position) => ({
      ...file,
      id: String(position + 1),
      name: `File ${position + 1}.png`,
    }));
    const firstPage = { files: files.slice(0, 40), total: 41, page: 1, hasMore: true };
    const initialData = { page: firstPage };
    let resolveRefresh: (page: typeof firstPage) => void = () => {};
    state.api.mockImplementation(async (url: string) => {
      if (isCollectionList(url)) return collectionPage([]);
      if (url.includes('page=2'))
        return { files: files.slice(40), total: 41, page: 2, hasMore: false };
      return new Promise<typeof firstPage>((resolve) => {
        resolveRefresh = resolve;
      });
    });
    const { rerender } = hydrate(tree({ initialData }));
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('button', { name: 'Open File 41.png' });
    fireEvent.click(screen.getByRole('button', { name: `Open ${files[index].name}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const organizer = screen.getByRole('dialog', { name: 'Add to collection' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(organizer).not.toBeInTheDocument());
    state.revision++;
    rerender(tree({ initialData }));
    expect(screen.getByRole('dialog', { name: files[index].name })).toBeInTheDocument();
    await act(async () =>
      resolveRefresh(kept ? firstPage : { ...firstPage, total: 40, hasMore: false }),
    );
    if (kept) {
      // The refresh keeps every page that was loaded, not only the first one.
      expect(screen.getByRole('dialog', { name: files[index].name })).toHaveTextContent(
        `${index + 1}/41`,
      );
    } else {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  });
  it.each([false, true])(
    'retries only remaining bulk deletion targets after partial success %s',
    async (partial) => {
      // Only a list longer than one request can succeed in part. Two per request keeps it short:
      // drawing 201 tiles took seconds on a busy computer.
      state.filesPerRequest = 2;
      const last = { ...file, id: 'last', name: 'Second.png' };
      const other = { ...file, id: 'other', name: 'Other.png' };
      let files = partial ? [file, other, last] : [file, last];
      let fail = true;
      const sent: string[][] = [];
      state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
        if (isCollectionList(url)) return collectionPage([]);
        if (options.method === 'DELETE') {
          const { ids } = JSON.parse(String(options.body)) as { ids: string[] };
          sent.push(ids);
          if (fail && ids.includes('last')) throw new Error('offline');
          files = files.filter((candidate) => !ids.includes(candidate.id));
          return { count: ids.length };
        }
        return { files, total: files.length, page: 1, hasMore: false };
      });
      const { rerender } = render(tree());
      fireEvent.click(await screen.findByLabelText('Select Quiet afternoon.png'));
      fireEvent.click(screen.getByText('Select loaded files'));
      fireEvent.click(screen.getByText('Delete files'));
      fireEvent.click(within(screen.getByRole('dialog')).getByText('Delete'));
      await screen.findByRole('alert');
      await waitFor(() => expect(state.refresh).toHaveBeenCalled());
      state.revision++;
      rerender(tree());
      await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAccessibleName(partial ? 'Delete this file?' : 'Delete these files?');
      const affectedFiles = within(dialog).getByRole('list', {
        name: partial ? '1 file in this selection' : '2 files in this selection',
      });
      expect(
        within(affectedFiles)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(partial ? ['Second.png'] : ['Quiet afternoon.png', 'Second.png']);
      sent.length = 0;
      fail = false;
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: 'Delete',
        }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(sent).toEqual([partial ? ['last'] : ['1', 'last']]);
      // Undo covers everything deleted, the first try included.
      expect(state.notify).toHaveBeenCalledWith(
        partial ? '3 files deleted' : '2 files deleted',
        'success',
        undefined,
        expect.anything(),
      );
      expect(state.notify).not.toHaveBeenCalledWith('0 files deleted');
    },
  );
  it('refills Favorites from page one after unfavoriting so shifted results are not skipped', async () => {
    let favorites = Array.from({ length: 41 }, (_, index) => ({
      ...file,
      id: String(index + 1),
      name: `Favorite ${index + 1}.png`,
      favorite: true,
    }));
    const initialData = {
      page: { files: favorites.slice(0, 40), total: 41, page: 1, hasMore: true },
    };
    state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
      if (isCollectionList(url)) return collectionPage([]);
      if (options.method === 'PATCH') {
        const removed = favorites[0];
        favorites = favorites.slice(1);
        return { file: { ...removed, favorite: false } };
      }
      const page = Number(new URL(url, 'http://local').searchParams.get('page') || 1);
      return {
        files: favorites.slice((page - 1) * 40, page * 40),
        page,
        total: favorites.length,
        hasMore: page * 40 < favorites.length,
      };
    });
    const { rerender } = hydrate(tree({ favorites: true, initialData }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Favorite 1.png' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from favorites' }),
    );
    await waitFor(() => expect(state.refresh).toHaveBeenCalled());
    state.revision++;
    rerender(tree({ favorites: true, initialData }));
    await screen.findByRole('button', { name: 'Open Favorite 41.png' });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByText('40 files')).toBeInTheDocument();
  });
  it('removes a renamed file that no longer matches the active search and requests a refill', async () => {
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'Quiet' },
    });
    await waitFor(() => expect(state.api).toHaveBeenCalledWith(expect.stringContaining('q=Quiet')));
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'File name' }), {
      target: { value: 'Invoice.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Open Invoice.png' })).not.toBeInTheDocument();
    expect(state.refresh).toHaveBeenCalled();
  });
  it('closes the viewer when organization removes its file from the current collection', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url: string, options?: RequestInit) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({
            files: [{ ...file, collections: ['3'] }],
            page: 1,
            total: 1,
            hasMore: false,
          })
        : base(url, options),
    );
    render(tree({ collectionId: '3' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    expect(screen.getByText('100B · image/png')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from collection' }));
    await screen.findByRole('button', { name: 'Add' });
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Add to collection' })).getByRole('button', {
        name: 'Close',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(state.refresh).toHaveBeenCalled();
  });
  it('keeps collection cards and their count visible while revalidating a client navigation', async () => {
    const collection = { id: '3', name: 'Quiet things', count: 0, cover: null, previews: [] };
    let finish!: (value: ReturnType<typeof collectionPage>) => void;
    state.api.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Collections initialCollections={collectionPage([collection]) as CollectionPage} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText('Quiet things')).toBeVisible();
    expect(screen.getByText('1 collection')).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await act(async () =>
      finish(collectionPage([{ ...collection, name: 'Fresh collection name' }])),
    );
    expect(screen.getByText('Fresh collection name')).toBeVisible();
  });
  it('keeps server-rendered results through hydration and still fetches filters and resets', async () => {
    const initialData = {
      page: { files: [file], total: 1, page: 1, hasMore: false },
    };
    hydrate(<React.StrictMode>{tree({ initialData })}</React.StrictMode>);
    expect(
      screen.getByRole('button', { name: messages.shelf.view.replace('{name}', file.name) }),
    ).toBeInTheDocument();
    expect(state.api).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Videos' }));
    await waitFor(() =>
      expect(state.api.mock.calls.some(([url]) => url.includes('type=video'))).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Everything' }));
    await waitFor(() =>
      expect(state.api.mock.calls.some(([url]) => url.includes('type=all'))).toBe(true),
    );
  });
  it('refreshes server-rendered results and only the open collection after an upload revision', async () => {
    const initialData = {
      page: { files: [file], total: 1, page: 1, hasMore: false },
      collection,
    };
    const { rerender } = hydrate(tree({ initialData, collectionId: '3' }));
    expect(state.api).not.toHaveBeenCalled();
    state.revision++;
    rerender(tree({ initialData, collectionId: '3' }));
    await waitFor(() => expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3'));
    // The library never loads the whole collection list; the picker pages it on demand.
    expect(state.api.mock.calls.some(([url]) => isCollectionList(url))).toBe(false);
    await waitFor(() =>
      expect(state.api.mock.calls.some(([url]) => url.startsWith('/api/v1/medias?'))).toBe(true),
    );
  });
  it('revalidates a prefetched client navigation so favorites cannot stay stale after another page changes them', async () => {
    const initialData = {
      page: { files: [file], total: 1, page: 1, hasMore: false },
    };
    state.api.mockImplementation(async (url: string) =>
      isCollectionList(url) ? collectionPage([]) : { files: [], total: 0, page: 1, hasMore: false },
    );
    render(tree({ initialData, favorites: true }));
    await screen.findByRole('heading', { name: messages.shelf.emptyState.favoritesTitle });
    expect(state.api.mock.calls.some(([url]) => url.includes('favorite=true'))).toBe(true);
  });
  it.each([{}, { favorites: true }, { collectionId: '3' }])(
    'uses one empty-state explanation without a redundant zero counter in %j',
    async (props) => {
      state.api.mockImplementation(async (url: string) =>
        isCollectionList(url)
          ? collectionPage([])
          : { files: [], page: 1, hasMore: false, total: 0 },
      );
      render(tree(props));
      await screen.findByRole('heading', {
        name: messages.shelf.emptyState[
          props.collectionId
            ? 'collectionTitle'
            : props.favorites
              ? 'favoritesTitle'
              : 'libraryTitle'
        ],
      });
      expect(screen.queryByText('0 files')).not.toBeInTheDocument();
      expect(screen.queryByText('No files yet')).not.toBeInTheDocument();
    },
  );
  it('uses plural labels and a plural notification when deleting several selected files', async () => {
    state.api.mockImplementation(async (url: string) =>
      isCollectionList(url)
        ? collectionPage([])
        : {
            files: [file, { ...file, id: '2', name: 'Second.png' }],
            page: 1,
            total: 2,
            hasMore: false,
          },
    );
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Second.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete files' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete these files?' });
    expect(state.api.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(state.notify).toHaveBeenCalledWith('2 files deleted', 'success', undefined, {
        label: 'Undo',
        onPress: expect.any(Function),
      }),
    );
    state.api.mockResolvedValueOnce({ count: 2 });
    await act(async () => state.notify.mock.lastCall![3].onPress());
    expect(state.api).toHaveBeenCalledWith('/api/v1/medias/deleted', {
      method: 'POST',
      body: JSON.stringify({ ids: ['1', '2'] }),
    });
    expect(state.notify).toHaveBeenLastCalledWith('2 files restored');
    expect(state.refresh).toHaveBeenCalledTimes(2);
  });
  it.each(['favorites', 'shared'] as const)(
    'keeps drag and drop visible in empty %s results',
    async (view) => {
      state.api.mockImplementation(async (url: string) =>
        isCollectionList(url)
          ? collectionPage([])
          : { files: [], page: 1, hasMore: false, total: 0 },
      );
      render(tree({ favorites: view === 'favorites' }));
      const drop = screen.getByRole('button', { name: messages.shelf.drop });
      if (view === 'shared') fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
      await screen.findByRole('heading', {
        name: messages.shelf.emptyState[view === 'favorites' ? 'favoritesTitle' : 'sharedTitle'],
      });
      expect(screen.getByRole('button', { name: messages.shelf.drop })).toBe(drop);
      expect(drop).toHaveAccessibleDescription(
        expect.stringContaining(messages.shelf.dropDestinationLibrary),
      );
      fireEvent.click(drop);
      expect(state.choose).toHaveBeenCalledWith(undefined);
      expect(state.api).toHaveBeenCalledWith(
        expect.stringContaining(view === 'favorites' ? 'favorite=true' : 'shared=true'),
      );
    },
  );
  it('combines shared-only results with file type and keeps both filters when loading more', async () => {
    state.api.mockImplementation(async (url: string) => {
      if (isCollectionList(url)) return collectionPage([]);
      const params = new URL(url, 'http://local').searchParams;
      const page = Number(params.get('page') || 1);
      return {
        files: [{ ...file, id: String(page), shared: true }],
        page,
        hasMore: page === 1,
        total: 2,
      };
    });
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
    fireEvent.click(screen.getByRole('button', { name: 'Images' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(expect.stringMatching(/type=image.*shared=true/)),
    );
    fireEvent.click(await screen.findByRole('button', { name: messages.shelf.loadMore }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(
        expect.stringMatching(/type=image.*shared=true.*page=2/),
      ),
    );
    expect(screen.getByRole('button', { name: 'Shared' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: messages.shelf.drop })).toBeInTheDocument();
  });
  it('removes a revoked file from shared results, closes its viewer, and preserves it in the library', async () => {
    let shared = true;
    state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
      if (isCollectionList(url)) return collectionPage([]);
      const updated = { ...file, shared, links: { ...file.links, share: '/s/new-id' } };
      if (options.method === 'DELETE') {
        shared = false;
        return { file: { ...updated, shared: false } };
      }
      const sharedOnly = new URL(url, 'http://local').searchParams.get('shared') === 'true';
      const files = sharedOnly && !shared ? [] : [updated];
      return { files, page: 1, hasMore: false, total: files.length };
    });
    render(tree());
    const open = await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    expect(open).toHaveAccessibleDescription('Images · Shared');
    fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(expect.stringContaining('shared=true')),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.stopSharing }));
    await screen.findByRole('heading', { name: messages.shelf.emptyState.sharedTitle });
    expect(state.api).toHaveBeenCalledWith('/api/v1/medias/1/share', { method: 'DELETE' });
    expect(state.notify).toHaveBeenCalledWith(messages.shelf.sharingStopped);
    expect(state.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Shared' })).toHaveFocus();
    expect(screen.queryByText('0 files')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.emptyState.showAll }));
    const privateFile = await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    expect(privateFile).toHaveAccessibleDescription('Images');
    expect(screen.getByRole('button', { name: 'Shared' })).toHaveAttribute('aria-pressed', 'false');
  });
  it('keeps shared files and their viewer available when revocation fails', async () => {
    state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
      if (isCollectionList(url)) return collectionPage([]);
      if (options.method === 'DELETE') throw new Error('Offline');
      return { files: [{ ...file, shared: true }], page: 1, hasMore: false, total: 1 };
    });
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(expect.stringContaining('shared=true')),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.stopSharing }));
    await waitFor(() =>
      expect(state.notify).toHaveBeenCalledWith(messages.shelf.requestFailed, 'danger'),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.shelf.stopSharing })).toBeEnabled();
    expect(state.refresh).not.toHaveBeenCalled();
  });
  it('clears the sharing filter together with search and type when there are no matches', async () => {
    state.api.mockImplementation(async (url: string) => {
      if (isCollectionList(url)) return collectionPage([]);
      const shared = new URL(url, 'http://local').searchParams.get('shared') === 'true';
      return { files: shared ? [] : [file], page: 1, hasMore: false, total: shared ? 0 : 1 };
    });
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
    await screen.findByRole('heading', { name: messages.shelf.emptyState.sharedTitle });
    fireEvent.click(screen.getByRole('button', { name: 'Images' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'missing' },
    });
    fireEvent.click(await screen.findByRole('button', { name: messages.shelf.emptyState.reset }));
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    expect(screen.getByRole('searchbox', { name: 'Search files' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Everything' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Shared' })).toHaveAttribute('aria-pressed', 'false');
  });
  it('keeps drag and drop discoverable in an empty library', async () => {
    state.api.mockImplementation(async (url: string) =>
      isCollectionList(url) ? collectionPage([]) : { files: [], page: 1, hasMore: false, total: 0 },
    );
    render(tree());
    await screen.findByRole('heading', { name: messages.shelf.emptyState.libraryTitle });
    expect(screen.getByText(messages.shelf.emptyState.libraryHint)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.drop }));
    expect(state.choose).toHaveBeenCalledWith(undefined);
    expect(screen.getAllByRole('button', { name: messages.shelf.drop })).toHaveLength(1);
  });
  it('explains an empty browse-only library and collection, with uploads switched off', async () => {
    state.readOnly = true;
    state.api.mockImplementation(async (url: string) =>
      url === '/api/v1/collections/3'
        ? { collection }
        : isCollectionList(url)
          ? collectionPage([])
          : { files: [], page: 1, hasMore: false, total: 0 },
    );
    const view = render(tree());
    await screen.findByRole('heading', { name: messages.shelf.emptyState.libraryTitle });
    expect(screen.getByText(messages.shelf.emptyState.libraryHintBrowse)).toBeInTheDocument();
    expect(screen.queryByText(messages.shelf.emptyState.libraryHint)).toBeNull();
    expect(screen.getByRole('button', { name: messages.shelf.drop })).toBeDisabled();
    view.unmount();
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: messages.shelf.emptyState.collectionTitle });
    expect(
      screen.getByText(
        messages.shelf.emptyState.collectionHintBrowse.replace('{action}', messages.shelf.organize),
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.shelf.drop })).toBeDisabled();
  });
  it('keeps the upload card available through type and search filters without changing the upload destination', async () => {
    const user = userEvent.setup();
    render(tree({ collectionId: '3' }));
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    const upload = screen.getByRole('button', { name: messages.shelf.drop });
    await user.click(screen.getByRole('button', { name: 'Images' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search files' }), 'Quiet');
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(
        expect.stringMatching(/q=Quiet.*type=image.*collection=3/),
      ),
    );
    expect(screen.getByRole('button', { name: messages.shelf.drop })).toBe(upload);
    await user.click(upload);
    expect(state.choose).toHaveBeenCalledWith('3');
    expect(screen.getByRole('searchbox', { name: 'Search files' })).toHaveValue('Quiet');
    expect(screen.getByRole('button', { name: 'Images' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('clears both search and file type from the no-matches action', async () => {
    const user = userEvent.setup();
    state.api.mockImplementation(async (url: string) => {
      if (isCollectionList(url)) return collectionPage([]);
      const params = new URL(url, 'http://local').searchParams;
      const matches = !params.get('q') && params.get('type') === 'all';
      return { files: matches ? [file] : [], page: 1, hasMore: false, total: matches ? 1 : 0 };
    });
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    await user.click(screen.getByRole('button', { name: 'Audio' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search files' }), 'missing');
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(expect.stringContaining('q=missing')),
    );
    await screen.findByRole('heading', { name: messages.shelf.emptyState.searchTitle });
    expect(screen.getByRole('button', { name: messages.shelf.drop })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: messages.shelf.emptyState.libraryTitle }),
    ).toBeNull();
    await user.click(await screen.findByRole('button', { name: messages.shelf.emptyState.reset }));
    expect(screen.getByRole('searchbox', { name: 'Search files' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Everything' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    expect(screen.getByRole('button', { name: messages.shelf.drop })).toBeInTheDocument();
  });
  it('keeps a visible collection-scoped drop zone when the collection is empty', async () => {
    state.api.mockImplementation(async (url: string) =>
      url === '/api/v1/collections/3'
        ? { collection }
        : { files: [], page: 1, hasMore: false, total: 0 },
    );
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: messages.shelf.emptyState.collectionTitle });
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.drop }));
    expect(state.choose).toHaveBeenCalledWith('3');
    expect(screen.getAllByRole('button', { name: messages.shelf.drop })).toHaveLength(1);
    expect(
      screen.getAllByRole('heading', { name: messages.shelf.emptyState.collectionTitle }),
    ).toHaveLength(1);
    expect(
      screen.getByText(messages.shelf.dropDestinationCollection, { exact: false }),
    ).toBeInTheDocument();
  });
  it('requests server-side favorites and file filters rather than filtering an all-files response', async () => {
    render(tree({ favorites: true }));
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(expect.stringMatching(/favorite=true/)),
    );
    await waitFor(() =>
      expect(state.api.mock.calls.some(([url]) => String(url).includes('type=audio'))).toBe(true),
    );
  });
  it('changes server ordering with the keyboard and returns focus to the sort control', async () => {
    const user = userEvent.setup();
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    const trigger = screen.getByRole('button', { name: 'Sort files: Date, newest first' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('menuitemradio', { name: 'Date, newest first' }),
    ).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() =>
      expect(state.api.mock.calls.some(([url]) => String(url).includes('order=oldest'))).toBe(true),
    );
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sort files: Date, oldest first' })).toHaveFocus();
  });
  it('searches filenames through the server', async () => {
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'summer' },
    });
    await waitFor(() =>
      expect(state.api.mock.calls.some(([url]) => String(url).includes('q=summer'))).toBe(true),
    );
  });
  it('binds a collection upload to that collection', async () => {
    render(tree({ collectionId: '3' }));
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.click(screen.getByRole('button', { name: /Drop files here/ }));
    expect(state.choose).toHaveBeenCalledWith('3');
  });
  it('favorites the file using an authenticated mutation', async () => {
    render(tree());
    await screen.findByRole('button', { name: 'Open Quiet afternoon.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to favorites' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith('/api/v1/medias/1', {
        method: 'PATCH',
        body: JSON.stringify({ favorite: true }),
      }),
    );
  });
  it.each(['unavailable', 'denied', 'failed', 'throws'])(
    'copies without an extra dialog when clipboard access is %s',
    async (mode) => {
      let rejectClipboard!: (error: Error) => void;
      vi.stubGlobal(
        'navigator',
        mode === 'unavailable'
          ? {}
          : {
              clipboard: {
                writeText: vi.fn(
                  () =>
                    new Promise<never>((_, reject) => {
                      rejectClipboard = reject;
                    }),
                ),
              },
            },
      );
      const copy = vi.fn(() => {
        expect((document.activeElement as HTMLTextAreaElement).value).toBe('http://local/s/id');
        if (mode === 'throws') throw new Error('Denied');
        return mode !== 'failed';
      });
      Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
      try {
        render(tree());
        fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
        const trigger = screen.getByRole('button', { name: 'Copy share link' });
        trigger.focus();
        fireEvent.click(trigger);
        if (mode !== 'unavailable') {
          await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled());
          trigger.blur();
          await act(async () => rejectClipboard(new Error('Denied')));
        }
        await waitFor(() =>
          expect(state.notify).toHaveBeenCalledWith(
            ...(['failed', 'throws'].includes(mode)
              ? [messages.shelf.linkCopyFailed, 'danger']
              : [messages.shelf.copied]),
          ),
        );
        expect(copy).toHaveBeenCalledWith('copy');
        expect(state.api).toHaveBeenCalledWith('/api/v1/medias/1/share', { method: 'POST' });
        expect(screen.queryByRole('textbox', { name: 'Share link' })).not.toBeInTheDocument();
        expect(document.querySelector('textarea')).toBeNull();
        await waitFor(() => expect(trigger).toHaveFocus());
      } finally {
        Reflect.deleteProperty(document, 'execCommand');
      }
    },
  );
  it('copies an existing share without refreshing the file or marking revocation busy', async () => {
    const base = state.api.getMockImplementation()!;
    const shared = {
      ...file,
      shared: true,
      links: { ...file.links, share: 'http://local/s/existing' },
    };
    state.api.mockImplementation((url, options) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({ files: [shared], total: 1, page: 1, hasMore: false })
        : base(url, options),
    );
    let finish!: () => void;
    const writeText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy share link' }));
    expect(writeText).toHaveBeenCalledWith('http://local/s/existing');
    expect(screen.getByRole('button', { name: 'Copy share link' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Stop sharing' })).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('link', { name: 'Open shared page' })).toHaveAttribute(
      'href',
      'http://local/s/existing',
    );
    expect(state.api.mock.calls.some(([url]) => url.endsWith('/share'))).toBe(false);
    await act(async () => finish());
    expect(state.notify).toHaveBeenLastCalledWith(messages.shelf.copied);
  });
  it('opens bulk organization without deleting or moving files', async () => {
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    await screen.findByRole('dialog', { name: 'Add to collection' });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/members', {
        method: 'POST',
        body: JSON.stringify({ ids: ['1'] }),
      }),
    );
    expect(state.api.mock.calls.some(([url]) => url === '/api/v1/medias/1')).toBe(false);
  });
  it('keeps both files selected when closing bulk organization', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({
            files: [file, { ...file, id: '2', name: 'Second.png' }],
            page: 1,
            hasMore: false,
            total: 2,
          })
        : base(url, options),
    );
    render(tree());
    const first = await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' });
    const second = screen.getByRole('checkbox', { name: 'Select Second.png' });
    fireEvent.click(first);
    fireEvent.click(second);
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(state.refresh).not.toHaveBeenCalled();
    expect(first).toBeChecked();
    expect(second).toBeChecked();
  });
  it('keeps the selection and the open organizer through a refresh, minus files that are gone', async () => {
    const base = state.api.getMockImplementation()!;
    const files = ['1', '2', '3'].map((id) => ({ ...file, id, name: `File ${id}.png` }));
    let listed = files;
    state.api.mockImplementation((url, options) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({ files: listed, page: 1, hasMore: false, total: listed.length })
        : url === '/api/v1/collections/3/members'
          ? Promise.resolve({})
          : base(url, options),
    );
    const { rerender } = render(tree());
    const upload = async (next: LibraryFile[]) => {
      listed = next;
      state.revision++;
      rerender(tree());
      await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
    };
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select File 1.png' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select File 2.png' }));

    // One upload finishes: the new file joins, the selection stays.
    await upload([{ ...file, id: '9', name: 'New.png' }, ...files]);
    await screen.findByRole('checkbox', { name: 'Select New.png' });
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    // Another one finishes while the organizer is open, and a chosen file left the results.
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
    await upload([files[0], files[2]]);
    await waitFor(() => expect(screen.getByText('1 selected')).toBeInTheDocument());
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add' }));
    expect(
      await within(dialog).findByRole('button', { name: 'Remove from collection' }),
    ).toBeEnabled();
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/members', {
      method: 'POST',
      body: JSON.stringify({ ids: ['1', '2'] }),
    });
  });
  it('adds more files than one request takes, and keeps what was saved when a part fails', async () => {
    state.filesPerRequest = 10;
    const base = state.api.getMockImplementation()!;
    const files = Array.from({ length: 12 }, (_, index) => ({
      ...file,
      id: String(index + 1),
      name: `File ${index + 1}.png`,
    }));
    const sent: string[][] = [];
    state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
      if (url.startsWith('/api/v1/medias?')) return { files, page: 1, hasMore: false, total: 12 };
      if (url !== '/api/v1/collections/3/members') return base(url, options);
      sent.push(JSON.parse(String(options.body)).ids);
      if (sent.length === 2) throw new Error('offline');
      return {};
    });
    render(tree());
    fireEvent.click(await screen.findByLabelText('Select File 1.png'));
    fireEvent.click(screen.getByText('Select loaded files'));
    fireEvent.click(screen.getByText('Add to collection', { selector: 'button, button *' }));
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    fireEvent.click(await within(dialog).findByText('Add'));
    await within(dialog).findByText(messages.shelf.requestFailed);
    expect(sent.map((ids) => ids.length)).toEqual([10, 2]);
    // Some files are in the collection now, some are not: both actions are offered.
    expect(within(dialog).getByLabelText('Remove from collection')).toBeEnabled();
    fireEvent.click(within(dialog).getByText('Add'));
    await waitFor(() => expect(within(dialog).queryByText('Add')).not.toBeInTheDocument());
    expect(new Set(sent.flat()).size).toBe(12);
  });
  it('starts with nothing selected under another filter', async () => {
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Images' }));
    await waitFor(() => expect(screen.queryByText('1 selected')).not.toBeInTheDocument());
    expect(
      await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }),
    ).not.toBeChecked();
  });
  it('switches every delete button off in a browse-only library, and nothing else', async () => {
    state.readOnly = true;
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    expect(screen.getByRole('button', { name: 'Delete collection' })).toBeDisabled();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    expect(screen.getByRole('button', { name: 'Delete file' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rename' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(state.api.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  });
  it('requires confirmation before file deletion', async () => {
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this file?' });
    expect(state.api.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith('/api/v1/medias', {
        method: 'DELETE',
        body: JSON.stringify({ ids: ['1'] }),
      }),
    );
  });
});

describe('library recovery and editing', () => {
  it.each(['Rename', 'Delete'])(
    'cancels %s without submitting or closing the viewer',
    async (action) => {
      render(tree());
      fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
      fireEvent.click(screen.getByRole('button', { name: action }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('heading', { name: file.name })).toBeInTheDocument();
      expect(state.api.mock.calls.some(([, options]) => options?.method)).toBe(false);
    },
  );
  it('renames a viewed file and preserves its viewer', async () => {
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'File name' }), {
      target: { value: 'Renamed.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await screen.findByRole('heading', { name: 'Renamed.png' });
    expect(state.api).toHaveBeenCalledWith('/api/v1/medias/1', {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Renamed.png' }),
    });
  });
  it('keeps failed rename and delete operations retryable', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      options?.method ? Promise.reject(new Error('offline')) : base(url, options),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Rename file' })).getByRole('button', {
        name: 'Close',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Rename file' })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
    expect(state.refresh).toHaveBeenCalledOnce();
  });
  it('creates and copies a collection link without opening a modal, then stops directly', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    const trigger = screen.getByRole('button', { name: 'Collection sharing' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('http://local/c/collection-id'));
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/share', { method: 'POST' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-pressed', 'true');

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    expect(await screen.findByRole('menuitem', { name: 'Sharing settings' })).toBeVisible();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop sharing' }));
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/share', {
        method: 'DELETE',
      }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-pressed', 'false');
    expect(state.notify).toHaveBeenLastCalledWith(
      messages.shelf.collectionShareStopped,
      'success',
      messages.shelf.collectionShareStoppedDescription,
    );
  });
  it('sets and removes a collection cover from the viewer and keeps a failed change retryable', async () => {
    const base = state.api.getMockImplementation()!;
    let fail = true;
    state.api.mockImplementation(async (url: string, options: RequestInit = {}) => {
      if (url === '/api/v1/collections/3' && options.method === 'PATCH') {
        if (fail) throw new Error('offline');
        const { coverMediaId } = JSON.parse(String(options.body));
        return { collection: { ...collection, coverMediaId } };
      }
      return base(url, options);
    });
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));

    fireEvent.click(screen.getByRole('button', { name: 'Set as cover' }));
    await waitFor(() =>
      expect(state.notify).toHaveBeenLastCalledWith(messages.shelf.requestFailed, 'danger'),
    );
    expect(screen.getByRole('button', { name: 'Set as cover' })).toBeEnabled();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Set as cover' }));
    // Only the saving action waits; the other viewer actions are merely unavailable.
    expect(screen.getByRole('button', { name: 'Set as cover' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Copy share link' })).not.toHaveAttribute(
      'aria-busy',
    );
    expect(await screen.findByRole('button', { name: 'Remove cover' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove cover' })).not.toHaveAttribute('aria-busy');
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3', {
      method: 'PATCH',
      body: JSON.stringify({ coverMediaId: '1' }),
    });
    expect(state.notify).toHaveBeenLastCalledWith(messages.shelf.coverSet);

    fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }));
    expect(await screen.findByRole('button', { name: 'Set as cover' })).toBeEnabled();
    expect(state.api).toHaveBeenLastCalledWith('/api/v1/collections/3', {
      method: 'PATCH',
      body: JSON.stringify({ coverMediaId: null }),
    });
    expect(state.notify).toHaveBeenLastCalledWith(messages.shelf.coverRemoved);
  });
  it('offers no cover outside a collection or for files that cannot be pictured', async () => {
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    expect(screen.getByRole('heading', { name: file.name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set as cover' })).not.toBeInTheDocument();
    cleanup();

    const base = state.api.getMockImplementation()!;
    const doc = { ...file, name: 'Notes.pdf', mime: 'application/pdf', kind: 'document' };
    state.api.mockImplementation(async (url: string, options: RequestInit = {}) =>
      url.startsWith('/api/v1/medias?')
        ? { files: [doc], page: 1, hasMore: false, total: 1 }
        : base(url, options),
    );
    render(tree({ collectionId: '3' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Notes.pdf' }));
    expect(screen.getByRole('heading', { name: 'Notes.pdf' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set as cover' })).not.toBeInTheDocument();
  });
  it('keeps a newly created collection share active when copying fails', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(false),
    });
    render(tree({ collectionId: '3' }));
    const trigger = await screen.findByRole('button', { name: 'Collection sharing' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
    await waitFor(() =>
      expect(state.notify).toHaveBeenCalledWith(
        messages.shelf.collectionShareCreatedCopyFailed,
        'danger',
      ),
    );
    expect(trigger).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('opens and closes the sharing settings of a collection', async () => {
    const user = userEvent.setup();
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation(async (url, options = {}) =>
      url === '/api/v1/collections/3'
        ? { collection: { ...collection, shared: true, shareUrl: '/c/collection-id' } }
        : base(url, options),
    );
    render(tree({ collectionId: '3' }));
    await user.click(await screen.findByRole('button', { name: 'Collection sharing' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sharing settings' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('opens and closes the sharing settings of a file', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation(async (url, options = {}) =>
      url.startsWith('/api/v1/medias?')
        ? { files: [{ ...file, shared: true }], page: 1, hasMore: false, total: 1 }
        : base(url, options),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: `Open ${file.name}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Sharing settings' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).not.toHaveAccessibleName(file.name);
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
    expect(await screen.findByRole('dialog', { name: file.name })).toBeInTheDocument();
  });
  it('keeps the collection opened while the edit of another one was saved', async () => {
    const base = state.api.getMockImplementation()!;
    let save = () => {};
    state.api.mockImplementation(async (url, options = {}) => {
      if (url === '/api/v1/collections/3' && options.method === 'PATCH')
        await new Promise<void>((resolve) => (save = resolve));
      if (url === '/api/v1/collections/4')
        return { collection: { ...collection, id: '4', name: 'Garden' } };
      return base(url, options);
    });
    const { rerender } = render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit collection' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Late name' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    rerender(tree({ collectionId: '4' }));
    await screen.findByRole('heading', { name: 'Garden', hidden: true });
    await act(async () => save());
    expect(screen.getByRole('heading', { name: 'Garden', hidden: true })).toBeInTheDocument();
    expect(screen.queryByText('Late name')).not.toBeInTheDocument();
  });
  it('sets a cover from the phone viewer, once', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation(async (url, options = {}) =>
      options.method === 'PATCH'
        ? { collection: { ...collection, coverMediaId: '1' } }
        : base(url, options),
    );
    render(tree({ collectionId: '3' }));
    fireEvent.click(await screen.findByRole('button', { name: `Open ${file.name}` }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set as cover' }));
    await waitFor(() => expect(state.notify).toHaveBeenCalledWith(messages.shelf.coverSet));
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3', {
      method: 'PATCH',
      body: JSON.stringify({ coverMediaId: '1' }),
    });
  });
  it('edits a collection title and description and reports invalid titles before retrying', async () => {
    const base = state.api.getMockImplementation()!;
    let rejected = false;
    state.api.mockImplementation((url, options) => {
      if (url === '/api/v1/collections/3' && options?.method === 'PATCH' && !rejected) {
        rejected = true;
        return Promise.reject(new ShelfApiError('invalidName', 400));
      }
      return base(url, options);
    });
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit collection' });
    const field = within(dialog).getByRole('textbox', { name: 'Title' });
    const description = within(dialog).getByRole('textbox', { name: 'Description' });
    expect(field).toHaveValue('Quiet things');
    expect(field).toHaveAccessibleDescription('12/100 characters');
    expect(field).toHaveFocus();
    expect(description).toHaveAttribute('rows', '8');
    fireEvent.change(field, { target: { value: 'New collection' } });
    fireEvent.change(description, { target: { value: 'A quiet note' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /without slashes or control characters/,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.refresh).toHaveBeenCalled());
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3', {
      method: 'PATCH',
      body: JSON.stringify({ name: 'New collection', description: 'A quiet note' }),
    });
    expect(screen.getByRole('heading', { name: 'New collection' })).toBeVisible();
    expect(screen.getByText('A quiet note')).toHaveClass('collection-description');
  });
  it.each([
    ['invalidInput', /500 characters/],
    ['requestFailed', messages.shelf.requestFailed],
  ])('explains a %s answer to an edited collection', async (code, text) => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      options?.method === 'PATCH'
        ? Promise.reject(new ShelfApiError(code, 422))
        : base(url, options),
    );
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit collection' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(dialog).toBeInTheDocument();
  });
  it('deletes a collection only after confirmation and navigates back', async () => {
    render(tree({ collectionId: '3' }));
    await screen.findByRole('heading', { name: 'Quiet things' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this collection?' });
    const hint = within(dialog).getByText('You can still find the files in your library.');
    expect(hint).toHaveTextContent('Quiet things');
    expect(hint.querySelector('br')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(state.push).toHaveBeenCalledWith('/collections'));
  });
  it('updates viewed file memberships without reloading the library when closing organization', async () => {
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    expect(screen.getByRole('list', { name: '1 file in this selection' })).toHaveTextContent(
      'Quiet afternoon.png',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('button', { name: 'Remove from collection' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from collection' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Remove from collection' }),
      ).not.toBeInTheDocument(),
    );
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/members', {
      method: 'DELETE',
      body: JSON.stringify({ ids: ['1'] }),
    });
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Add to collection' })).getByRole('button', {
        name: 'Close',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Add to collection' })).not.toBeInTheDocument(),
    );
    expect(state.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /Quiet afternoon/ })).toBeInTheDocument();
  });
  it('reports membership failure and permits another attempt', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      url.endsWith('/members')
        ? Promise.reject(new ShelfApiError('unknownError', 500))
        : base(url, options),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  });
  it('notifies on favorite or share failures and copies successfully on retry', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      options?.method ? Promise.reject(new Error('offline')) : base(url, options),
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Add to favorites' }));
    await waitFor(() =>
      expect(state.notify).toHaveBeenCalledWith(messages.shelf.requestFailed, 'danger'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy share link' }));
    await waitFor(() => expect(state.notify).toHaveBeenCalledTimes(2));
    state.api.mockImplementation(base);
    fireEvent.click(screen.getByRole('button', { name: 'Copy share link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('http://local/s/id'));
    expect(state.notify).toHaveBeenLastCalledWith(messages.shelf.copied);
  });
  it('removes an unfavorited result from favorites and closes its viewer', async () => {
    const favorite = { ...file, favorite: true };
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({ files: [favorite], page: 1, total: 1, hasMore: false })
        : base(url, options),
    );
    render(tree({ favorites: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from favorites' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      screen.queryByRole('button', { name: 'Open Quiet afternoon.png' }),
    ).not.toBeInTheDocument();
  });
  it('selects all loaded files, deselects one and clears selection', async () => {
    const second = { ...file, id: '2', name: 'Second.png' };
    state.api.mockResolvedValue({
      files: [file, second],
      page: 1,
      total: 2,
      hasMore: false,
    });
    render(tree());
    const first = await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' });
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('button', { name: 'Select loaded files' }));
    expect(screen.getByRole('checkbox', { name: 'Select Second.png' })).toBeChecked();
    fireEvent.click(first);
    expect(first).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.getByRole('checkbox', { name: 'Select Second.png' })).not.toBeChecked();
  });
  it('navigates a viewer using buttons and arrow keys and ignores typing targets', async () => {
    state.api.mockResolvedValue({
      files: [file, { ...file, id: '2', name: 'Second.png' }],
      page: 1,
      total: 2,
      hasMore: false,
    });
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next file' }));
    expect(screen.getByRole('heading', { name: 'Second.png' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous file' }));
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    expect(screen.getByRole('heading', { name: 'Second.png' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: file.name })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search files' }), {
      key: 'ArrowRight',
    });
    expect(screen.getByRole('heading', { name: file.name })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('deduplicates pagination results and keeps existing files on a pagination failure', async () => {
    let page = 0;
    state.api.mockImplementation(async (url) => {
      if (isCollectionList(url)) return collectionPage([]);
      if (url === '/api/v1/collections/3') return { collection };
      page++;
      if (page === 3) throw new Error('offline');
      return {
        files: page === 1 ? [file] : [file, { ...file, id: '2', name: 'Second.png' }],
        page,
        total: 3,
        hasMore: true,
      };
    });
    render(tree({ favorites: true, collectionId: '3' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await screen.findByRole('button', { name: 'Open Second.png' });
    expect(screen.getAllByRole('button', { name: 'Open Quiet afternoon.png' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
    expect(screen.getByRole('button', { name: 'Open Second.png' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.refresh).toHaveBeenCalled();
  });
  it('keeps the count on the title line while more files or a search load', async () => {
    const pending: Array<(value: unknown) => void> = [];
    state.api.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    const answer = (value: unknown) => act(async () => pending.at(-1)!(value));
    render(tree());
    await waitFor(() => expect(pending).toHaveLength(1));
    await answer({ files: [file], page: 1, total: 41, hasMore: true });
    const line = within(screen.getByRole('heading', { level: 1, name: 'Library' }).parentElement!);
    expect(line.getByText('41 files')).toBeVisible();
    expect(line.getByRole('button', { name: 'Sort files: Date, newest first' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(line.getByText('41 files')).toBeVisible();
    await answer({ files: [], page: 2, total: 41, hasMore: false });

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'quiet' },
    });
    await waitFor(() => expect(pending).toHaveLength(3));
    expect(line.getByText('41 files')).toBeVisible();
    await answer({ files: [file], page: 1, total: 1, hasMore: false });
    expect(line.getByText('1 file')).toBeVisible();
  });
  it('ignores stale list and pagination responses after the search changes', async () => {
    const pending: Array<{
      url: string;
      resolve: (value: unknown) => void;
      reject: (error: unknown) => void;
    }> = [];
    state.api.mockImplementation((url: string) => {
      if (isCollectionList(url)) return Promise.resolve(collectionPage([]));
      return new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
    });
    const page = (files: LibraryFile[], hasMore = false) => ({
      files,
      page: 1,
      total: files.length,
      hasMore,
    });
    render(tree());
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0].resolve(page([file], true)));
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(pending).toHaveLength(2));

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'summer' },
    });
    await waitFor(() => expect(pending.some(({ url }) => url.includes('q=summer'))).toBe(true));
    const latest = pending.find(({ url }) => url.includes('q=summer'))!;
    await act(async () => latest.resolve(page([{ ...file, id: '8', name: 'Summer.png' }])));
    await act(async () => pending[1].resolve(page([{ ...file, id: '7', name: 'Stale page.png' }])));

    expect(await screen.findByRole('button', { name: 'Open Summer.png' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Stale page.png' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('ignores a stale failure that settles after a newer search succeeds', async () => {
    const pending: Array<{
      url: string;
      reject: (error: unknown) => void;
      resolve: (value: unknown) => void;
    }> = [];
    state.api.mockImplementation((url: string) => {
      if (isCollectionList(url)) return Promise.resolve(collectionPage([]));
      return new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
    });
    render(tree());
    await waitFor(() => expect(pending).toHaveLength(1));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'summer' },
    });
    await waitFor(() => expect(pending.some(({ url }) => url.includes('q=summer'))).toBe(true));
    const latest = pending.find(({ url }) => url.includes('q=summer'))!;
    await act(async () => {
      latest.resolve({ files: [file], page: 1, total: 1, hasMore: false });
      pending[0].reject(new Error('offline'));
    });
    expect(
      await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('reports an initial request failure and retries through the shared refresh', async () => {
    state.api.mockRejectedValue(new Error('offline'));
    render(tree());
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.refresh).toHaveBeenCalled();
  });
});

describe('collection creation and recovery', () => {
  const collectionsTree = () => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <Collections />
    </NextIntlClientProvider>
  );
  it('keeps server-rendered collections through hydration until uploads change them', async () => {
    const collection = { id: '3', name: 'Quiet things', count: 0, cover: null, previews: [] };
    const element = (
      <NextIntlClientProvider locale="en" messages={messages}>
        <Collections initialCollections={collectionPage([collection]) as CollectionPage} />
      </NextIntlClientProvider>
    );
    const { rerender } = hydrate(element);
    expect(screen.getByText('Quiet things')).toBeVisible();
    expect(state.api).not.toHaveBeenCalled();
    state.revision++;
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Collections initialCollections={collectionPage([collection]) as CollectionPage} />
      </NextIntlClientProvider>,
    );
    await waitFor(() =>
      expect(state.api).toHaveBeenCalledWith('/api/v1/collections?order=newest&page=1'),
    );
  });
  it.each(['resolves', 'rejects'])(
    'ignores a collection request that %s after leaving the page',
    async (outcome) => {
      let settle!: () => void;
      state.api.mockReturnValue(
        new Promise((resolve, reject) => {
          settle = () =>
            outcome === 'resolves' ? resolve(collectionPage([])) : reject(new Error('offline'));
        }),
      );
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { unmount } = render(collectionsTree());
      unmount();
      await act(async () => settle());
      expect(error).not.toHaveBeenCalled();
      error.mockRestore();
    },
  );
  // A stand-in for the server: name search, order and 40-item pages, like listCollections.
  function serveCollections(all: LibraryCollection[]) {
    state.api.mockImplementation(async (url: string) => {
      const params = new URL(url, 'http://local').searchParams;
      const q = (params.get('q') || '').toLowerCase();
      const page = Number(params.get('page'));
      const matches = all.filter((item) => item.name.toLowerCase().includes(q));
      if (params.get('order') === 'oldest') matches.reverse();
      return collectionPage(matches.slice((page - 1) * 40, page * 40), {
        total: matches.length,
        page,
        hasMore: page * 40 < matches.length,
      });
    });
  }
  const many = Array.from({ length: 48 }, (_, index) => ({
    ...collection,
    id: String(48 - index),
    name: `Collection ${48 - index}`,
  }));
  const hrefs = () => screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  it('pages, searches and sorts collections on the server', async () => {
    serveCollections(many);
    render(collectionsTree());
    await screen.findByText('48 collections');
    expect(hrefs()).toHaveLength(40);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(hrefs()).toHaveLength(48));
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    const search = screen.getByRole('searchbox', { name: 'Search collections' });
    fireEvent.change(search, { target: { value: '  COLLECTION 4  ' } });
    await screen.findByText('10 collections');
    expect(state.api).toHaveBeenLastCalledWith(
      '/api/v1/collections?q=COLLECTION+4&order=newest&page=1',
    );
    expect(hrefs()[0]).toBe('/collections/48');

    fireEvent.keyDown(screen.getByRole('button', { name: 'Sort collections: Newest first' }), {
      key: 'Enter',
    });
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Oldest first' }), { detail: 1 });
    await waitFor(() => expect(hrefs()[0]).toBe('/collections/4'));

    fireEvent.change(search, { target: { value: 'no matches here' } });
    const empty = await screen.findByRole('heading', { name: 'No matching collections' });
    fireEvent.click(within(empty.parentElement!).getByRole('button', { name: 'Clear search' }));
    await screen.findByText('48 collections');
  });
  it('never lets an older search overwrite a newer one', async () => {
    let finishOld!: (value: ReturnType<typeof collectionPage>) => void;
    state.api.mockImplementation((url: string) => {
      if (url.includes('q=old'))
        return new Promise((resolve) => {
          finishOld = resolve;
        });
      if (url.includes('q=new'))
        return Promise.resolve(collectionPage([{ ...collection, id: '9', name: 'New result' }]));
      return Promise.resolve(collectionPage([]));
    });
    render(collectionsTree());
    const search = await screen.findByRole('searchbox', { name: 'Search collections' });
    fireEvent.change(search, { target: { value: 'old' } });
    await waitFor(() => expect(finishOld).toBeTypeOf('function'));
    fireEvent.change(search, { target: { value: 'new' } });
    await screen.findByText('New result');
    await act(async () =>
      finishOld(collectionPage([{ ...collection, id: '8', name: 'Stale result' }])),
    );
    expect(screen.getByText('New result')).toBeVisible();
    expect(screen.queryByText('Stale result')).not.toBeInTheDocument();
  });
  it('cancels collection creation without submitting the form', async () => {
    state.api.mockResolvedValue(collectionPage([]));
    render(collectionsTree());
    await screen.findByText(messages.shelf.noCollections);
    expect(screen.queryByRole('button', { name: messages.shelf.drop })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: messages.shelf.newCollection })[0]);
    fireEvent.change(screen.getByRole('textbox', { name: /^Collection name/ }), {
      target: { value: 'Unsubmitted collection' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(state.api.mock.calls.some(([, options]) => options?.method)).toBe(false);
  });
  it('creates a collection and clears the form on success', async () => {
    state.api.mockResolvedValue(collectionPage([]));
    render(collectionsTree());
    await screen.findByText(messages.shelf.noCollections);
    fireEvent.click(screen.getAllByRole('button', { name: messages.shelf.newCollection })[1]);
    const dialog = screen.getByRole('dialog', { name: messages.shelf.newCollection });
    expect(dialog).toHaveClass('mobile-sheet');
    expect(within(dialog).getByRole('button', { name: 'Create' })).toBeDisabled();
    expect(dialog.querySelector('.dialog-actions')?.previousElementSibling).toHaveClass(
      'dialog-scroll-body',
    );
    fireEvent.change(screen.getByRole('textbox', { name: /^Collection name/ }), {
      target: { value: 'Summer' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() =>
      expect(state.notify).toHaveBeenCalledWith(messages.shelf.collectionCreated),
    );
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections', {
      method: 'POST',
      body: JSON.stringify({ name: 'Summer' }),
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it.each([true, false])('keeps failed creation retryable (invalid name: %s)', async (invalid) => {
    state.api.mockImplementation(async (_url, options) => {
      if (options?.method)
        throw invalid ? new ShelfApiError('invalidName', 400) : new Error('offline');
      return collectionPage([]);
    });
    render(collectionsTree());
    fireEvent.click(screen.getAllByRole('button', { name: messages.shelf.newCollection })[0]);
    fireEvent.change(screen.getByRole('textbox', { name: /^Collection name/ }), {
      target: { value: 'Summer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      invalid ? /without slashes or control characters/ : messages.shelf.requestFailed,
    );
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('marks the shared collections of the list', async () => {
    state.api.mockResolvedValue(
      collectionPage([
        { ...collection, shared: true },
        { ...collection, id: '4', name: 'Garden' },
      ]),
    );
    render(collectionsTree());
    const card = await screen.findByRole('link', { name: /Quiet things/ });
    expect(card).toHaveTextContent('Shared');
    expect(screen.getByRole('link', { name: /Garden/ })).not.toHaveTextContent('Shared');
  });
  it('keeps a failed collection load distinct from an empty list and retries it', async () => {
    state.api.mockRejectedValueOnce(new Error('offline'));
    state.api.mockResolvedValue(collectionPage([]));
    render(collectionsTree());
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
    expect(screen.queryByText(messages.shelf.noCollections)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(messages.shelf.noCollections)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(state.refresh).not.toHaveBeenCalled();
  });
});

it('connects mobile viewer navigation, favorite, sharing and management to library state', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const second = { ...file, id: '2', name: 'Notes.txt', kind: 'other', mime: 'text/plain' };
  let current = { ...file, kind: 'other', mime: 'text/plain' };
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  state.api.mockImplementation(async (url, options) => {
    if (isCollectionList(url)) return collectionPage([]);
    if (url.endsWith('/share')) {
      current = { ...current, shared: options?.method === 'POST' };
      return { file: current, shareUrl: 'http://local/s/id' };
    }
    if (options?.method === 'PATCH') {
      current = { ...current, ...JSON.parse(options.body) };
      return { file: current };
    }
    return { files: [current, second], total: 2, page: 1, hasMore: false };
  });
  render(tree());
  fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next file' }));
  expect(screen.getByRole('button', { name: /File details: Notes.txt/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Previous file' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Add to favorites' }),
  );
  await waitFor(() =>
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from favorites' }),
    ).toBeInTheDocument(),
  );
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Share' }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy share link' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('http://local/s/id'));
  fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith('/api/v1/medias/1/share', { method: 'DELETE' }),
  );
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Stop sharing' })).not.toBeInTheDocument(),
  );
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Share' })).getByRole('button', { name: 'Close' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
  const organize = screen.getByRole('dialog', { name: 'Add to collection' });
  expect(within(organize).queryByRole('link', { name: 'Collections' })).not.toBeInTheDocument();
  expect(
    await within(organize).findByRole('textbox', { name: /^Collection name/ }),
  ).toHaveAttribute('maxlength', '100');
  expect(within(organize).getByRole('button', { name: 'Create' })).toBeDisabled();
});

describe('inline organization collection creation', () => {
  const collection = { id: '8', name: 'New home', count: 0, cover: null, previews: [] };
  async function openEmpty() {
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
    fireEvent.change(await within(dialog).findByRole('textbox', { name: /^Collection name/ }), {
      target: { value: 'New home' },
    });
    return within(dialog);
  }
  function mockEmpty(
    create: () => Promise<unknown>,
    members = () => Promise.resolve({}),
    refreshed: Promise<void> = Promise.resolve(),
  ) {
    const base = state.api.getMockImplementation()!;
    let created = false;
    state.api.mockImplementation((url: string, options?: RequestInit) => {
      if (url === '/api/v1/collections' && options?.method === 'POST')
        return create().then((result) => {
          created = true;
          return result;
        });
      if (isCollectionList(url))
        return created
          ? refreshed.then(() => collectionPage([collection]))
          : Promise.resolve(collectionPage([]));
      if (url.endsWith('/members')) return members();
      return base(url, options);
    });
  }
  it('creates and adds the selected files without leaving the drawer', async () => {
    mockEmpty(() => Promise.resolve({ collection }));
    const dialog = await openEmpty();
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }));
    expect(await dialog.findByRole('button', { name: 'Remove from collection' })).toBeEnabled();
    expect(dialog.getByText('Quiet afternoon.png')).toBeInTheDocument();
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections', {
      method: 'POST',
      body: JSON.stringify({ name: 'New home' }),
    });
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/8/members', {
      method: 'POST',
      body: JSON.stringify({ ids: ['1'] }),
    });
  });
  it.each([false, true])(
    'keeps collection creation retryable (invalid name: %s)',
    async (invalid) => {
      const create = vi
        .fn()
        .mockRejectedValueOnce(
          invalid ? new ShelfApiError('invalidName', 422) : new Error('offline'),
        )
        .mockResolvedValue({ collection });
      mockEmpty(create);
      const dialog = await openEmpty();
      fireEvent.click(dialog.getByRole('button', { name: 'Create' }));
      expect(await dialog.findByRole('alert')).toHaveTextContent(
        invalid
          ? messages.shelf.invalidCollectionName.replace('{max}', '100')
          : messages.shelf.requestFailed,
      );
      expect(dialog.getByRole('textbox', { name: /^Collection name/ })).toHaveValue('New home');
      fireEvent.click(dialog.getByRole('button', { name: 'Create' }));
      expect(await dialog.findByRole('button', { name: 'Remove from collection' })).toBeEnabled();
      expect(create).toHaveBeenCalledTimes(2);
    },
  );
  it('retries membership on the created collection without creating it again', async () => {
    const create = vi.fn().mockResolvedValue({ collection });
    const members = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    // The refreshed list answers only after adding the files has already failed.
    let refresh!: () => void;
    mockEmpty(create, members, new Promise<void>((resolve) => (refresh = resolve)));
    const dialog = await openEmpty();
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
    expect(dialog.queryByRole('button', { name: 'Create' })).not.toBeInTheDocument();
    expect(dialog.queryByRole('textbox', { name: /^Collection name/ })).not.toBeInTheDocument();
    refresh();
    expect(await dialog.findByText('New home')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    expect(await dialog.findByRole('button', { name: 'Remove from collection' })).toBeEnabled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(members).toHaveBeenCalledTimes(2);
  });
  it('offers add and remove together for mixed memberships', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url: string, options?: RequestInit) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({
            files: [
              { ...file, collections: ['3'] },
              { ...file, id: '2', name: 'Other.png' },
            ],
            total: 2,
            page: 1,
            hasMore: false,
          })
        : base(url, options),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Other.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const row = (await screen.findByText('Quiet things')).closest('.membership-row')!;
    expect(within(row as HTMLElement).getByRole('button', { name: 'Add' })).toBeEnabled();
    const remove = within(row as HTMLElement).getByRole('button', {
      name: 'Remove from collection',
    });
    expect(remove).not.toHaveTextContent('Remove');
    fireEvent.click(remove);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Remove from collection' }),
      ).not.toBeInTheDocument(),
    );
    expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/members', {
      method: 'DELETE',
      body: JSON.stringify({ ids: ['1', '2'] }),
    });
  });
});

it('loads the new collection when the page moves to another collection', async () => {
  const initialData = { page: { files: [file], total: 1, page: 1, hasMore: false }, collection };
  const base = state.api.getMockImplementation()!;
  state.api.mockImplementation((url: string, options?: RequestInit) =>
    url === '/api/v1/collections/4'
      ? Promise.resolve({ collection: { ...collection, id: '4', name: 'Other place' } })
      : base(url, options),
  );
  const { rerender } = hydrate(tree({ initialData, collectionId: '3' }));
  expect(state.api).not.toHaveBeenCalledWith('/api/v1/collections/3');
  rerender(tree({ initialData, collectionId: '4' }));
  await waitFor(() => expect(state.api).toHaveBeenCalledWith('/api/v1/collections/4'));
  expect(await screen.findByRole('heading', { name: 'Other place' })).toBeVisible();
});

it('focuses the name field when the picker finds no collections at all', async () => {
  const base = state.api.getMockImplementation()!;
  state.api.mockImplementation((url: string, options?: RequestInit) =>
    isCollectionList(url) ? Promise.resolve(collectionPage([])) : base(url, options),
  );
  render(tree());
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
  const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
  const field = await within(dialog).findByRole('textbox', { name: /^Collection name/ });
  await waitFor(() => expect(field).toHaveFocus());
  expect(within(dialog).queryByRole('searchbox')).not.toBeInTheDocument();
});

it('keeps current collections visible while a new search is loading', async () => {
  let finish!: (value: ReturnType<typeof collectionPage>) => void;
  state.api.mockImplementation((url: string) =>
    url.includes('q=')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(collectionPage([collection])),
  );
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Collections />
    </NextIntlClientProvider>,
  );
  await screen.findByText('Quiet things');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search collections' }), {
    target: { value: 'Other' },
  });
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  expect(screen.getByText('Quiet things')).toBeVisible();
  expect(screen.getByRole('status')).toBeInTheDocument();
  await act(async () => finish(collectionPage([{ ...collection, id: '5', name: 'Other' }])));
  expect(await screen.findByText('Other')).toBeVisible();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

describe('library edge cases', () => {
  const two = [file, { ...file, id: '2', name: 'Second.png' }];
  function listing(files: LibraryFile[]) {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url: string, options?: RequestInit) =>
      url.startsWith('/api/v1/medias?')
        ? Promise.resolve({ files, page: 1, total: files.length, hasMore: false })
        : base(url, options),
    );
  }
  it('keeps the chosen file type visible in an overflowing strip', async () => {
    render(tree());
    const strip = await screen.findByRole('group', { name: messages.shelf.fileTypeFilter });
    const scrollTo = vi.fn();
    Object.defineProperties(strip, {
      scrollWidth: { value: 500 },
      clientWidth: { value: 200 },
      scrollLeft: { value: 100 },
      scrollTo: { value: scrollTo },
    });
    const place = (name: string, left: number) =>
      Object.defineProperties(screen.getByRole('button', { name }), {
        offsetLeft: { value: left },
        offsetWidth: { value: 60 },
      });
    place(messages.shelf.type_image, 0);
    place(messages.shelf.type_video, 150);
    place(messages.shelf.type_other, 400);
    vi.stubGlobal('matchMedia', undefined);
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.type_image }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.type_other }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 280, behavior: 'instant' });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    fireEvent.click(screen.getByRole('button', { name: messages.shelf.type_video }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 100, behavior: 'smooth' });
    await act(async () => {});
  });
  it('ignores collection details that arrive after unmounting', async () => {
    let finish!: (value: unknown) => void;
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url: string, options?: RequestInit) =>
      url === '/api/v1/collections/3'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : base(url, options),
    );
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = render(tree({ collectionId: '3' }));
    await waitFor(() => expect(finish).toBeDefined());
    view.unmount();
    await act(async () => finish({ collection }));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
  describe('while the library refreshes behind what is on screen', () => {
    const second = { ...file, id: '2', name: 'Second.png' };
    const added = { ...file, id: '9', name: 'Just added.png' };
    const pending: Array<{
      url: string;
      resolve: (value: unknown) => void;
      reject: (error: unknown) => void;
    }> = [];
    const answer = (index: number, files: LibraryFile[], page: number, hasMore: boolean) =>
      act(async () => pending[index].resolve({ files, page, total: 3, hasMore }));
    async function open() {
      pending.length = 0;
      state.api.mockImplementation((url: string) => {
        if (isCollectionList(url)) return Promise.resolve(collectionPage([]));
        return new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
      });
      const view = render(tree());
      await waitFor(() => expect(pending).toHaveLength(1));
      await answer(0, [file], 1, true);
      return () => {
        state.revision++;
        view.rerender(tree());
      };
    }
    const tile = (name: string) => screen.queryByRole('button', { name: `Open ${name}` });

    it('shows no loading, and the new files when they arrive', async () => {
      const refresh = await open();
      const before = document.body.textContent;
      refresh();
      await waitFor(() => expect(pending).toHaveLength(2));
      expect(document.body.textContent).toBe(before);
      expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();
      await answer(1, [added, file], 1, true);
      expect(tile('Just added.png')).toBeInTheDocument();
    });

    it('keeps the files and the selection when it fails', async () => {
      const refresh = await open();
      fireEvent.click(screen.getByRole('checkbox', { name: `Select ${file.name}` }));
      refresh();
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending[1].reject(new Error('offline')));
      expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
      expect(tile(file.name)).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: `Select ${file.name}` })).toBeChecked();
    });

    it('never leaves the files of other filters on screen when it fails', async () => {
      const refresh = await open();
      fireEvent.click(screen.getByRole('button', { name: 'Videos' }));
      await waitFor(() => expect(pending).toHaveLength(2));
      refresh();
      await waitFor(() => expect(pending).toHaveLength(3));
      await act(async () => pending[2].reject(new Error('offline')));
      expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
      expect(tile(file.name)).not.toBeInTheDocument();
    });

    it('also loads the page that was on its way', async () => {
      const refresh = await open();
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await waitFor(() => expect(pending).toHaveLength(2));
      refresh();
      await waitFor(() => expect(pending).toHaveLength(3));
      await answer(1, [second], 2, false);
      await answer(2, [added, file], 1, true);
      await waitFor(() => expect(pending).toHaveLength(4));
      expect(pending[3].url).toContain('page=2');
      await answer(3, [second], 2, false);
      for (const { name } of [added, file, second]) expect(tile(name)).toBeInTheDocument();
    });

    it('asks an import to wait once more than the first page is loaded', async () => {
      await open();
      expect(state.importRun.holdRefresh).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await waitFor(() => expect(pending).toHaveLength(2));
      await answer(1, [second], 2, false);
      expect(state.importRun.holdRefresh).toHaveBeenCalledExactlyOnceWith('scrolled');
      expect(state.releaseRefresh).not.toHaveBeenCalled();
      cleanup();
      expect(state.releaseRefresh).toHaveBeenCalledOnce();
    });
  });
  it('ignores a stale pagination failure after the search changes', async () => {
    const pending: Array<{
      url: string;
      reject: (error: unknown) => void;
      resolve: (value: unknown) => void;
    }> = [];
    state.api.mockImplementation((url: string) => {
      if (isCollectionList(url)) return Promise.resolve(collectionPage([]));
      return new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
    });
    render(tree());
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0].resolve({ files: [file], page: 1, total: 2, hasMore: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(pending).toHaveLength(2));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'summer' },
    });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[1].reject(new Error('offline')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('shows a known API error code and copies through the page when nothing is focused', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url, options) =>
      options?.method && !url.endsWith('/share')
        ? Promise.reject(new ShelfApiError('linkCopyFailed', 400))
        : base(url, options),
    );
    vi.stubGlobal('navigator', {});
    const copy = vi.fn(() => {
      expect(document.activeElement?.parentElement).toBe(document.body);
      return true;
    });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
    try {
      render(tree());
      fireEvent.click(await screen.findByRole('button', { name: 'Add to favorites' }));
      await waitFor(() =>
        expect(state.notify).toHaveBeenCalledWith(messages.shelf.linkCopyFailed, 'danger'),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
      (document.activeElement as HTMLElement).blur();
      fireEvent.click(screen.getByRole('button', { name: 'Copy share link' }));
      await waitFor(() => expect(state.notify).toHaveBeenLastCalledWith(messages.shelf.copied));
      expect(copy).toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, 'execCommand');
    }
  });
  it('keeps organization open while busy and updates only the targeted files', async () => {
    listing(two);
    let finish!: (value: unknown) => void;
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url: string, options?: RequestInit) =>
      url.endsWith('/members')
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : base(url, options),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Add to collection' })).toBeInTheDocument();
    await act(async () => finish({}));
    expect(
      await within(dialog).findByRole('button', { name: 'Remove from collection' }),
    ).toBeEnabled();
  });
  it('does not create an unnamed collection from the organization form', async () => {
    const base = state.api.getMockImplementation()!;
    state.api.mockImplementation((url: string, options?: RequestInit) =>
      isCollectionList(url) ? Promise.resolve(collectionPage([])) : base(url, options),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
    fireEvent.submit(
      (await within(dialog).findByRole('textbox', { name: /^Collection name/ })).closest('form')!,
    );
    expect(state.api).not.toHaveBeenCalledWith(
      '/api/v1/collections',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  it('refreshes a collection after removing selected files from it', async () => {
    listing([{ ...file, collections: ['3'] }]);
    render(tree({ collectionId: '3' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to collection' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Remove from collection' }));
    expect(await within(dialog).findByRole('button', { name: 'Add' })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(state.refresh).toHaveBeenCalled());
  });
  it('ignores handled and unrelated keys in the viewer', async () => {
    listing(two);
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiet afternoon.png' }));
    const handled = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    handled.preventDefault();
    act(() => {
      document.body.dispatchEvent(handled);
    });
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(screen.getByRole('heading', { name: file.name })).toBeInTheDocument();
  });
  it('names an unknown collection generically when renaming or deleting it', async () => {
    render(tree({ collectionId: '9' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit collection' }));
    expect(screen.getByRole('textbox', { name: /^Title/ })).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete collection' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Delete this collection?' })).getByText(
        messages.shelf.collections,
      ),
    ).toBeInTheDocument();
  });
  it('drops a selected file renamed out of the active search', async () => {
    render(tree());
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search files' }), {
      target: { value: 'Quiet' },
    });
    await waitFor(() => expect(state.api).toHaveBeenCalledWith(expect.stringContaining('q=Quiet')));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiet afternoon.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'File name' }), {
      target: { value: 'Invoice.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('checkbox', { name: /Select/ })).toBeNull();
  });
});

// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { PublicCollection, PublicCollectionFile } from '@/types/library';
import { RecipientCollection } from '@/components/shelf/RecipientCollection';

vi.mock('@/components/shelf/AppearanceControls', () => ({ ThemeToggle: () => null }));
vi.mock('@/components/shelf/RecipientImage', () => ({
  RecipientImage: ({
    file,
    controls,
    onNavigate,
  }: {
    file: PublicCollectionFile;
    controls: React.ReactNode;
    onNavigate: (direction: -1 | 1) => void;
  }) => (
    <div>
      <span data-source={file.links.original}>{file.name}</span>
      <button onClick={() => onNavigate(1)}>swipe next</button>
      {controls}
    </div>
  ),
}));

const first: PublicCollectionFile = {
  id: '1',
  name: 'Sunrise.jpg',
  mime: 'image/jpeg',
  size: '1024',
  createdAt: '2026-12-01T10:00:00.000Z',
  kind: 'image',
  links: {
    original: '/c/share/raw/one',
    thumbnail: '/c/share/thumb/one',
    poster: null,
    preview: null,
    live: null,
    download: '/c/share/dl/one',
  },
};
const collection: PublicCollection = {
  uid: 'share',
  name: 'A quiet weekend',
  count: 2,
  files: [first],
  nextCursor: 'cursor-one',
  hasMore: true,
  allowDownload: true,
  description: null,
  cover: null,
  preview: null,
};

function show(value: PublicCollection = collection) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RecipientCollection collection={value} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(
      () =>
        ({
          matches: true,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens a collection-scoped file, offers its permitted download and restores the gallery', () => {
  show({ ...collection, hasMore: false, count: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  const dialog = screen.getByRole('dialog', { name: 'Sunrise.jpg' });
  expect(dialog.querySelector('.mobile-viewer-media')).toBeInTheDocument();
  expect(dialog.querySelector('.mobile-viewer-footer')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute(
    'href',
    first.links.download,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('reuses one normal animated desktop viewer for a 1,000-file collection', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(
      (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    ),
  );
  const { baseElement, container } = show({ ...collection, hasMore: true, count: 1_000 });
  const gallery = container.querySelector('.gallery.library-gallery');
  expect(gallery).toBeInTheDocument();
  expect(gallery?.querySelectorAll('.picture')).toHaveLength(1);
  expect(gallery?.querySelector('.picture-caption')).toHaveTextContent('Sunrise.jpg');
  expect(gallery?.querySelector('.select-file')).not.toBeInTheDocument();
  expect(gallery?.querySelector('.favorite')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Load more' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  const dialog = screen.getByRole('dialog', { name: 'Sunrise.jpg' });
  expect(dialog.querySelector('.viewer-media-stage')).toBeInTheDocument();
  expect(dialog.querySelectorAll('.viewer-media-stage')).toHaveLength(1);
  expect(dialog.querySelector('.viewer-info')).toHaveTextContent('Sunrise.jpg');
  expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute(
    'href',
    first.links.download,
  );
  expect(baseElement.querySelector('.mobile-viewer-media')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add to favorites' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
});

it('loads another page without duplicating files and navigates to the new item', async () => {
  const second = {
    ...first,
    id: '2',
    name: 'Field recording.mp3',
    kind: 'audio' as const,
    mime: 'audio/mpeg',
    links: { ...first.links, original: '/c/share/raw/two', thumbnail: null },
  };
  vi.mocked(fetch).mockResolvedValue(
    new Response(
      JSON.stringify({ files: [first, second], count: 2, nextCursor: null, hasMore: false }),
    ),
  );
  show();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Load more' })));
  expect(await screen.findByRole('button', { name: 'Open Field recording.mp3' })).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Open Sunrise.jpg' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(screen.getByRole('dialog', { name: 'Field recording.mp3' })).toBeInTheDocument();
});

it('renders the collection cover and description, preserving description line breaks', () => {
  const { container } = show({
    ...collection,
    cover: '/c/share/raw/cover.jpg',
    description: 'A quiet note\nFor everyone',
  });
  expect(container.querySelector('.recipient-collection-cover img')).toHaveAttribute(
    'src',
    '/c/share/raw/cover.jpg',
  );
  expect(container.querySelector('.recipient-collection-description')).toHaveTextContent(
    'A quiet note For everyone',
  );
});

it('loads the next page from the viewer boundary before advancing', async () => {
  const second = {
    ...first,
    id: '2',
    name: 'Evening.jpg',
    links: { ...first.links, original: '/c/share/raw/two' },
  };
  vi.mocked(fetch).mockResolvedValue(
    new Response(JSON.stringify({ files: [second], count: 2, nextCursor: null, hasMore: false })),
  );
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'swipe next' })));
  expect(await screen.findByRole('dialog', { name: 'Evening.jpg' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith('/c/share/items?cursor=cursor-one');
});

it('keeps the open viewer and never duplicates a file that reappears on a later page', async () => {
  const later = {
    ...first,
    id: '9',
    name: 'Later.jpg',
    links: { ...first.links, original: '/c/share/raw/later' },
  };
  vi.mocked(fetch).mockResolvedValueOnce(
    new Response(
      JSON.stringify({ files: [first, later], count: 2, nextCursor: null, hasMore: false }),
    ),
  );
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Load more' })));
  expect(await screen.findByRole('button', { name: 'Open Later.jpg' })).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Open Sunrise.jpg' })).toHaveLength(1);
  expect(screen.getByRole('dialog')).toBeVisible();
});

it('keeps failed pagination retryable and never invents a download action', async () => {
  vi.mocked(fetch)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ files: [], count: 1, nextCursor: null, hasMore: false })),
    );
  show({
    ...collection,
    files: [{ ...first, links: { ...first.links, download: null } }],
  });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Load more' })));
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  expect(screen.queryByRole('link', { name: 'Download original' })).not.toBeInTheDocument();
});

it('renders an empty shared collection distinctly', () => {
  show({ ...collection, count: 0, files: [], hasMore: false });
  expect(screen.getByText('Nothing has been shared here yet')).toBeVisible();
  expect(screen.queryByText('Empty for now')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Nothing has been shared here yet' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
});

it.each([
  ['mobile', () => true],
  ['desktop', (query: string) => query.includes('prefers-reduced-motion')],
])(
  'fades the %s arrows at the ends and keeps next visibly busy while the next page loads',
  async (_layout, matches) => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(
        (query: string) =>
          ({
            matches: matches(query),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          }) as unknown as MediaQueryList,
      ),
    );
    const second = {
      ...first,
      id: '2',
      name: 'Evening.jpg',
      links: { ...first.links, original: '/c/share/raw/two' },
    };
    let resolve: (response: Response) => void = () => {};
    vi.mocked(fetch).mockReturnValue(new Promise<Response>((done) => (resolve = done)));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
    const previous = () => screen.getByRole('button', { name: 'Previous file' });
    const next = () => screen.getByRole('button', { name: 'Next file' });
    // Nothing before the first file: the arrow is unavailable, not waiting.
    expect(previous()).toBeDisabled();
    expect(previous()).not.toHaveAttribute('aria-busy');
    expect(next()).toBeEnabled();

    fireEvent.click(next());
    await waitFor(() => expect(next()).toHaveAttribute('aria-busy', 'true'));
    expect(next()).toBeDisabled();
    // Swiping (mobile) or the arrow key must not start a second page request.
    const swipe = screen.queryByRole('button', { name: 'swipe next' });
    if (swipe) fireEvent.click(swipe);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(fetch).toHaveBeenCalledOnce();

    await act(async () =>
      resolve(
        new Response(
          JSON.stringify({ files: [second], count: 2, nextCursor: null, hasMore: false }),
        ),
      ),
    );
    expect(await screen.findByRole('dialog', { name: 'Evening.jpg' })).toBeInTheDocument();
    expect(next()).toBeDisabled();
    expect(next()).not.toHaveAttribute('aria-busy');
    expect(previous()).toBeEnabled();
  },
);

const desktop = () =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn(
      (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    ),
  );
const evening = {
  ...first,
  id: '2',
  name: 'Evening.jpg',
  links: { ...first.links, original: '/c/share/raw/two' },
};

it('moves both ways with the arrow keys, stops at the ends and closes', async () => {
  desktop();
  show({ ...collection, files: [first, evening], nextCursor: null, hasMore: false });
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  const press = (key: string) => fireEvent.keyDown(window, { key });
  press('ArrowLeft');
  expect(screen.getByRole('dialog', { name: 'Sunrise.jpg' })).toBeInTheDocument();
  await act(async () => press('ArrowRight'));
  await act(async () => press('ArrowRight'));
  expect(screen.getByRole('dialog', { name: 'Evening.jpg' })).toBeInTheDocument();
  press('ArrowLeft');
  expect(screen.getByRole('dialog', { name: 'Sunrise.jpg' })).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('leaves an arrow key alone that something else already used', () => {
  show({ ...collection, files: [first, evening], hasMore: false });
  fireEvent.click(screen.getByRole('button', { name: 'Open Sunrise.jpg' }));
  const event = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
  event.preventDefault();
  act(() => void window.dispatchEvent(event));
  expect(screen.getByRole('dialog', { name: 'Sunrise.jpg' })).toBeInTheDocument();
});

it('says so when the server refuses more files, without a cursor to ask from', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 401 }));
  show({ ...collection, nextCursor: null });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Load more' })));
  expect(fetch).toHaveBeenCalledWith('/c/share/items');
  expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
});

it('loads more for its slideshow', async () => {
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ files: [evening], count: 2, nextCursor: null, hasMore: false }),
  );
  show();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Slideshow' })));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/c/share/items?cursor=cursor-one'));
  expect(
    await screen.findByRole('button', { name: 'Open Evening.jpg', hidden: true }),
  ).toBeTruthy();
});

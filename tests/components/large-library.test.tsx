// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { LibraryFile, LibraryPage } from '@/types/library';

const drawn = vi.hoisted(() => [] as string[]);
vi.mock('@/components/shelf/FilePreview', async (original) => ({
  ...(await original<typeof import('@/components/shelf/FilePreview')>()),
  FileThumbnail: ({ file }: { file: { name: string } }) => {
    drawn.push(file.name);
    return null;
  },
}));
const api = vi.hoisted(() => vi.fn());
vi.mock('@/components/shelf/api', () => ({ shelfApi: api }));
import { LibraryGallery } from '@/components/shelf/library/LibraryGallery';
import { LibraryTile } from '@/components/shelf/library/LibraryTile';
import { loadPages } from '@/components/shelf/library/libraryPages';

const file = (id: number): LibraryFile => ({
  id: String(id),
  name: `Photo ${id}`,
  mime: 'image/jpeg',
  size: '5',
  createdAt: '2026-12-01T00:00:00Z',
  timelineAt: '2026-12-01T00:00:00Z',
  kind: 'image',
  favorite: false,
  shared: false,
  passwordProtected: false,
  expiresAt: null,
  collections: [],
  links: {
    original: '/raw/a',
    download: '/dl/a',
    thumbnail: '/thumb/a',
    poster: null,
    preview: null,
    live: null,
    share: '/s/a',
  },
});
beforeEach(() => {
  drawn.length = 0;
  api.mockReset();
});
afterEach(cleanup);

it('redraws only the tile that changed, and always calls the current handlers', () => {
  const files = [file(1), file(2), file(3)];
  const gallery = (shown: LibraryFile[], selected: string[], onOpen: () => void) => (
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <LibraryGallery
        files={shown}
        selected={selected}
        // New functions on every draw, as the library passes them.
        onSelect={() => {}}
        onOpen={() => onOpen()}
        onFavorite={() => {}}
        loading={false}
        error=""
        favorites={false}
        sharedOnly={false}
        filtered={false}
        search=""
        type="all"
        onReset={() => {}}
      />
    </NextIntlClientProvider>
  );
  const first = vi.fn();
  const second = vi.fn();
  const view = render(gallery(files, [], first));
  expect(drawn).toHaveLength(3);
  drawn.length = 0;
  view.rerender(gallery(files, ['2'], second));
  expect(screen.getByRole('checkbox', { name: 'Select Photo 2' })).toBeChecked();
  view.rerender(gallery([files[0], files[1], { ...files[2], favorite: true }], ['2'], second));
  expect(drawn.filter((name) => name === 'Photo 1')).toEqual([]);
  expect(drawn).toContain('Photo 3');
  fireEvent.click(screen.getByRole('button', { name: 'Open Photo 1' }));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
});

it('shows where a document was found, on screen and to screen readers', () => {
  const textMatch = { before: '…the total of ', match: 'INVOICE', after: ' 2041 is due…' };
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <LibraryTile
        file={{ ...file(1), kind: 'document', textMatch }}
        priority={false}
        selected={false}
        placing={false}
        onSelect={() => {}}
        onOpen={() => {}}
        onFavorite={() => {}}
      />
    </NextIntlClientProvider>,
  );
  const words = '…the total of INVOICE 2041 is due…';
  expect(screen.getByRole('button', { name: 'Open Photo 1' })).toHaveAccessibleDescription(
    `Documents · ${words}`,
  );
  const [shown] = screen.getAllByText('INVOICE');
  expect(shown.tagName).toBe('MARK');
  expect(shown.parentElement).toHaveTextContent(words);
});

function serve(total: number) {
  api.mockImplementation(async (address: string): Promise<LibraryPage> => {
    const page = Number(address);
    const files = Array.from({ length: total }, (_, index) => file(index)).slice(
      (page - 1) * 40,
      page * 40,
    );
    return { files, total, page, hasMore: page * 40 < total };
  });
}

it('refreshes as many pages as were loaded, in order', async () => {
  serve(1000);
  const result = await loadPages(String, 9);
  expect(result).toMatchObject({ page: 9, total: 1000, hasMore: true });
  expect(result.files.map(({ id }) => Number(id))).toEqual([...Array(360).keys()]);
  expect(api).toHaveBeenCalledTimes(9);
});

it('stops at the last page when files are gone, and lists a shifted file once', async () => {
  serve(70);
  const result = await loadPages(String, 9);
  expect(result).toMatchObject({ page: 2, hasMore: false });
  expect(result.files).toHaveLength(70);
  api
    .mockResolvedValueOnce({ files: [file(1), file(2)], page: 1, total: 4, hasMore: true })
    .mockResolvedValueOnce({ files: [file(2), file(3)], page: 2, total: 4, hasMore: false });
  expect((await loadPages(String, 2)).files.map(({ id }) => id)).toEqual(['1', '2', '3']);
});

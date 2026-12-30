// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { LibraryFile } from '@/types/library';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/components/shelf/api', () => ({ shelfApi: api }));
import { useLibraryFeed } from '@/components/shelf/library/useLibraryFeed';

const textMatch = { before: '…the total of ', match: 'invoice', after: ' 2041 is due…' };
const file = (id: string, name: string, more: Partial<LibraryFile> = {}) =>
  ({ id, name, kind: 'document', favorite: false, shared: false, ...more }) as LibraryFile;
const uploads = {
  revision: 0,
  importRun: { holdRefresh: () => () => {} },
} as unknown as Parameters<typeof useLibraryFeed>[0]['uploads'];
const errorText = () => 'failed';

beforeEach(() => {
  api.mockReset().mockResolvedValue({
    files: [file('1', 'Scan.pdf', { textMatch }), file('2', 'Invoice.pdf')],
    page: 1,
    total: 2,
    hasMore: false,
  });
});

async function searched() {
  const { result } = renderHook(() =>
    useLibraryFeed({ favorites: false, hydrated: true, uploads, errorText }),
  );
  act(() => result.current.setSearch('invoice'));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.files).toHaveLength(2);
  return result;
}

it('keeps a document found by its text, with its excerpt, after it is edited', async () => {
  const result = await searched();
  // The server answers an edit with the plain file: it knows nothing of the search.
  act(() => result.current.replace(file('1', 'Scan.pdf', { favorite: true })));
  act(() => result.current.replace(file('1', 'Paper.pdf', { favorite: true })));
  expect(result.current.files[0]).toMatchObject({ name: 'Paper.pdf', favorite: true, textMatch });
  expect(result.current.total).toBe(2);
});

it('still drops a file found by its name once the name no longer matches', async () => {
  const result = await searched();
  act(() => result.current.setSelected(['2']));
  act(() => result.current.replace(file('2', 'Paper.pdf')));
  expect(result.current.files.map(({ id }) => id)).toEqual(['1']);
  expect(result.current.total).toBe(1);
  expect(result.current.selected).toEqual([]);
});

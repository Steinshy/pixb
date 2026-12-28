// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/components/shelf/api', () => ({ shelfApi: api }));
import { useCollectionPages } from '@/lib/hooks/useCollectionPages';

const page = (number: number, ids: string[], hasMore: boolean) => ({
  collections: ids.map((id) => ({ id })),
  total: 9,
  page: number,
  hasMore,
  deletedFiles: 0,
});
const open = () =>
  renderHook((props: { revision: number }) => useCollectionPages({ query: '', ...props }), {
    initialProps: { revision: 0 },
  });
type Pages = ReturnType<typeof useCollectionPages>;
const ids = (pages: Pages) => pages.collections.map(({ id }) => id);

beforeEach(() => api.mockReset());
afterEach(cleanup);

it('asks for the next page once, and for none after the last', async () => {
  api.mockResolvedValueOnce(page(1, ['1'], true));
  const { result } = open();
  await waitFor(() => expect(result.current.hasMore).toBe(true));
  let answer = (_: unknown) => {};
  api.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  act(() => void result.current.loadMore());
  await act(() => result.current.loadMore());
  await act(async () => answer(page(2, ['1', '2'], false)));
  expect(ids(result.current)).toEqual(['1', '2']);
  await act(() => result.current.loadMore());
  expect(api).toHaveBeenCalledTimes(2);
});

it.each([
  ['answer', (send: Settle) => send.resolve(page(2, ['late'], true))],
  ['failure', (send: Settle) => send.reject(new Error('offline'))],
])('ignores a late %s of a list that was reloaded meanwhile', async (_, settle) => {
  api.mockResolvedValueOnce(page(1, ['1'], true));
  const { result, rerender } = open();
  await waitFor(() => expect(result.current.hasMore).toBe(true));
  let send!: Settle;
  api.mockImplementationOnce(() => new Promise((resolve, reject) => (send = { resolve, reject })));
  act(() => void result.current.loadMore());
  api.mockResolvedValueOnce(page(1, ['new'], true));
  rerender({ revision: 1 });
  await waitFor(() => expect(ids(result.current)).toEqual(['new']));
  await act(async () => settle(send));
  expect(ids(result.current)).toEqual(['new']);
  expect(result.current).toMatchObject({ failed: false, loadingMore: false });
});
type Settle = { resolve: (value: unknown) => void; reject: (cause: Error) => void };

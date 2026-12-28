// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/components/shelf/api', () => ({ shelfApi: api }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
import { useArrange } from '@/components/shelf/library/useArrange';
import { useFileActions } from '@/components/shelf/library/useFileActions';

const notify = vi.fn();
const uploads = { notify, refresh: vi.fn() };
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('moves nothing when no file waits for a place', async () => {
  const { result } = renderHook(() =>
    useArrange({
      collectionId: '3',
      feed: {},
      uploads,
      errorText: String,
    } as unknown as Parameters<typeof useArrange>[0]),
  );
  await act(() => result.current.place('start'));
  expect(api).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  expect(result.current.saving).toBe(false);
});

it('sets no cover without an open picture', async () => {
  const { result } = renderHook(() =>
    useFileActions({
      viewed: null,
      uploads,
      errorText: String,
    } as unknown as Parameters<typeof useFileActions>[0]),
  );
  await act(() => result.current.toggleCover());
  expect(api).not.toHaveBeenCalled();
  expect(result.current.busy).toBe(false);
});

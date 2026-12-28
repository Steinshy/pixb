// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryCollection } from '@/types/library';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/components/shelf/api', () => ({ shelfApi: api }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
import { useCollectionSharing } from '@/components/shelf/library/useCollectionSharing';

const collection: LibraryCollection = {
  id: '3',
  name: 'Trip',
  description: null,
  count: 1,
  cover: null,
  previews: [],
  shared: false,
  shareUrl: null,
  allowDownload: true,
  passwordProtected: false,
  expiresAt: null,
  coverMediaId: null,
};
const shared = { ...collection, shared: true, shareUrl: '/c/abc' };
const link = 'https://pixb.test/c/abc';
const notify = vi.fn();
const copyText = vi.fn();

type Options = Parameters<typeof useCollectionSharing>[0];
function open(initial?: LibraryCollection, collectionId = '3') {
  return renderHook(
    (props: { collectionId: string }) =>
      useCollectionSharing({
        ...props,
        initialData: initial && ({ collection: initial } as Options['initialData']),
        hydrated: true,
        uploads: { revision: 0, notify } as unknown as Options['uploads'],
        errorText: (error) => (error as Error).message,
        copyText,
      }),
    { initialProps: { collectionId } },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  copyText.mockResolvedValue(true);
});
afterEach(cleanup);

it('copies the link a shared collection already has', async () => {
  const { result } = open(shared);
  await act(() => result.current.copyCollectionShare());
  expect(copyText).toHaveBeenCalledWith(
    new URL('/c/abc', window.location.href).href,
    document.activeElement,
  );
  expect(api).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith('collectionShareCopied');
});

it.each([
  ['an existing link', shared, 'linkCopyFailed'],
  ['a new link', collection, 'collectionShareCreatedCopyFailed'],
])('says so when %s could not be copied', async (_, initial, message) => {
  api.mockResolvedValue({ collection: shared, shareUrl: link });
  copyText.mockResolvedValue(false);
  const { result } = open(initial);
  await act(() => result.current.copyCollectionShare());
  expect(notify).toHaveBeenCalledExactlyOnceWith(message, 'danger');
  // The link exists either way.
  expect(result.current.activeCollection?.shared).toBe(true);
});

it('explains what kept it from sharing or from stopping, and can be tried again', async () => {
  api.mockRejectedValue(new Error('offline'));
  const { result } = open(collection);
  await act(() => result.current.copyCollectionShare());
  expect(notify).toHaveBeenLastCalledWith('offline', 'danger');
  expect(result.current.collectionSharingOperation).toBeNull();

  const other = open(shared);
  await act(() => other.result.current.stopCollectionSharing());
  expect(notify).toHaveBeenCalledTimes(2);
  expect(other.result.current.activeCollection?.shared).toBe(true);
  expect(other.result.current.collectionSharingOperation).toBeNull();
});

it('does one thing at a time, and nothing without a shared collection', async () => {
  let answer = (_: unknown) => {};
  api.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const { result } = open(shared);
  act(() => void result.current.stopCollectionSharing());
  await act(async () => {
    await result.current.stopCollectionSharing();
    await result.current.copyCollectionShare();
  });
  expect(api).toHaveBeenCalledOnce();
  expect(copyText).not.toHaveBeenCalled();
  await act(async () => answer({ collection }));
  await act(() => result.current.stopCollectionSharing());
  expect(api).toHaveBeenCalledOnce();
});

it('shows nothing of a collection that could not be loaded', async () => {
  api.mockRejectedValue(new Error('offline'));
  const { result } = open();
  await waitFor(() => expect(api).toHaveBeenCalledWith('/api/v1/collections/3'));
  await act(async () => {
    await result.current.copyCollectionShare();
    await result.current.stopCollectionSharing();
  });
  expect(result.current.activeCollection).toBeUndefined();
  expect(api).toHaveBeenCalledOnce();
});

it('leaves the collection opened meanwhile as it is', async () => {
  let answer = (_: unknown) => {};
  api.mockImplementation((_url: string, options?: RequestInit) =>
    options?.method === 'POST'
      ? new Promise((resolve) => (answer = resolve))
      : Promise.resolve({ collection: { ...collection, id: '4', name: 'Garden' } }),
  );
  const { result, rerender } = open(collection);
  act(() => void result.current.copyCollectionShare());
  rerender({ collectionId: '4' });
  await waitFor(() => expect(result.current.activeCollection?.name).toBe('Garden'));
  await act(async () => answer({ collection: shared, shareUrl: link }));
  expect(result.current.activeCollection).toMatchObject({ id: '4', shared: false });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { LibraryFile } from '@/types/library';

const state = vi.hoisted(() => ({ notify: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: state.refresh }) }));
vi.mock('@/components/shelf/ShelfUploads', () => ({
  useShelfUploads: () => ({ notify: state.notify }),
}));
vi.mock('@/components/shelf/AppearanceControls', () => ({ ThemeToggle: () => null }));
import { FileShareDialog } from '@/components/shelf/FileShareDialog';
import { LibraryViewer } from '@/components/shelf/library/LibraryViewer';
import { RecipientGate } from '@/components/shelf/RecipientGate';

const file: LibraryFile = {
  id: '3',
  name: 'notes.txt',
  mime: 'application/zip',
  size: '5',
  createdAt: '2026-12-01T00:00:00Z',
  timelineAt: '2026-12-01T00:00:00Z',
  kind: 'other',
  favorite: false,
  shared: true,
  passwordProtected: false,
  expiresAt: null,
  collections: [],
  links: {
    original: '/raw/a',
    download: '/dl/a',
    thumbnail: null,
    poster: null,
    preview: null,
    live: null,
    share: '/s/a',
  },
};
const show = (node: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('sets a password on a file link, without the collection-only download setting', async () => {
  const onChange = vi.fn();
  const onClose = vi.fn();
  show(<FileShareDialog file={file} onChange={onChange} onClose={onClose} />);
  expect(screen.queryByText(messages.shelf.collectionShareAllowDownloads)).toBeNull();
  fireEvent.click(
    screen.getByRole('switch', { name: messages.shelf.collectionSharePasswordProtection }),
  );
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'quiet boat' } });

  vi.mocked(fetch).mockResolvedValueOnce(Response.json({}, { status: 500 }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(screen.getByText(messages.shelf.fileShareFailed)).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveValue('quiet boat');
  expect(onChange).not.toHaveBeenCalled();

  const saved = { ...file, passwordProtected: true };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ file: saved }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  const [url, options] = vi.mocked(fetch).mock.calls[1];
  expect(url).toBe('/api/v1/medias/3/share');
  expect(options?.method).toBe('PATCH');
  expect(JSON.parse(String(options?.body))).toEqual({ password: 'quiet boat', expiresAt: null });
  expect(onChange).toHaveBeenCalledWith(saved);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it.each([false, true])('offers the settings only while shared (mobile: %s)', (mobile) => {
  const onAction = vi.fn();
  const viewer = (shared: boolean) => (
    <LibraryViewer
      viewed={{ ...file, shared }}
      setViewed={vi.fn()}
      files={[file]}
      mobile={mobile}
      action={null}
      busy={false}
      deleteLocked={false}
      sharingOperation={null}
      savingCover={false}
      coverTarget={null}
      onFavorite={vi.fn()}
      onCopy={vi.fn()}
      onRevoke={vi.fn()}
      onToggleCover={vi.fn()}
      onAction={onAction}
    />
  );
  const openShare = () => mobile && fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  const name = messages.shelf.collectionSharingSettings;
  const { unmount } = show(viewer(false));
  openShare();
  expect(screen.queryByRole('button', { name })).toBeNull();
  unmount();
  show(viewer(true));
  openShare();
  fireEvent.click(screen.getByRole('button', { name }));
  expect(onAction).toHaveBeenCalledWith('share');
});

it('unlocks a protected file at its own address', async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ state: 'available' }));
  show(<RecipientGate kind="file" state="passwordRequired" uid="abc" />);
  expect(screen.getByRole('heading')).toHaveTextContent(messages.shelf.fileProtectedTitle);
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'quiet boat' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Unlock file' })));
  expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/s/abc/unlock');
  expect(state.refresh).toHaveBeenCalled();
  cleanup();
  show(<RecipientGate kind="file" state="expired" uid="abc" />);
  expect(screen.getByRole('heading')).toHaveTextContent(messages.shelf.fileExpiredTitle);
});

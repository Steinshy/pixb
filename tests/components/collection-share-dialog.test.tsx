// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { LibraryCollection } from '@/types/library';

const state = vi.hoisted(() => ({ api: vi.fn(), notify: vi.fn() }));
vi.mock('@/components/shelf/api', () => ({ shelfApi: state.api }));
vi.mock('@/components/shelf/ShelfUploads', () => ({
  useShelfUploads: () => ({ notify: state.notify }),
}));
import { CollectionShareDialog } from '@/components/shelf/CollectionShareDialog';
import { resolveShareExpiration } from '@/components/shelf/CollectionShareExpirationField';
import { CollectionShareSettingsForm } from '@/components/shelf/CollectionShareSettingsForm';

const privateCollection: LibraryCollection = {
  id: '3',
  name: 'Quiet things',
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
const sharedCollection = { ...privateCollection, shared: true, shareUrl: '/c/public-token' };

function show(collection = sharedCollection, onChange = vi.fn(), onClose = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CollectionShareDialog collection={collection} onChange={onChange} onClose={onClose} />
    </NextIntlClientProvider>,
  );
  return { onChange, onClose };
}

function chooseExpiration(label: string | RegExp) {
  fireEvent.pointerDown(screen.getByRole('button', { name: /Link expiration:/i }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(screen.getByRole('menuitemradio', { name: label }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true }) as MediaQueryList),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('saves all edited settings in one atomic request', async () => {
  const now = new Date('2026-12-05T12:00:00.000Z');
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const future = new Date(now.getTime() + 86_400_000);
  const updated = {
    ...sharedCollection,
    allowDownload: false,
    passwordProtected: true,
    expiresAt: future.toISOString(),
  };
  state.api.mockResolvedValue({ collection: updated, shareUrl: 'https://pixb.test/c/x' });
  const { onClose } = show(sharedCollection);
  expect(screen.getByRole('dialog', { name: 'Sharing settings' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Access and permissions' })).toBeVisible();
  expect(screen.queryByLabelText('Public title')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Personal message')).not.toBeInTheDocument();
  expect(
    screen.getByText(
      'Turning this off removes download buttons, but anything the browser can display can still be saved.',
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show download buttons' }));
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('switch', { name: 'Password protection' }));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'quiet-passphrase' } });
  chooseExpiration('24 hours');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(state.api).toHaveBeenCalledWith('/api/v1/collections/3/share', {
    method: 'PATCH',
    body: JSON.stringify({
      allowDownload: false,
      expiresAt: future.toISOString(),
      password: 'quiet-passphrase',
    }),
  });
  expect(state.notify).toHaveBeenCalledWith(messages.shelf.collectionShareSettingsUpdated);
  expect(onClose).toHaveBeenCalledOnce();
});

it('preserves or removes an existing password from the protection switch', async () => {
  const protectedCollection = { ...sharedCollection, passwordProtected: true };
  state.api.mockResolvedValue({
    collection: protectedCollection,
    shareUrl: 'https://pixb.test/c/x',
  });
  show(protectedCollection);
  expect(screen.getByRole('switch', { name: 'Password protection' })).toBeChecked();
  expect(screen.getByLabelText('New password')).toBeVisible();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(JSON.parse(state.api.mock.calls[0][1].body)).not.toHaveProperty('password');

  fireEvent.click(screen.getByRole('switch', { name: 'Password protection' }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(JSON.parse(state.api.mock.calls[1][1].body)).toMatchObject({ password: null });
});

it('accepts a one-character collection password', async () => {
  state.api.mockResolvedValue({
    collection: { ...sharedCollection, passwordProtected: true },
    shareUrl: 'https://pixb.test/c/x',
  });
  show(sharedCollection);
  fireEvent.click(screen.getByRole('switch', { name: 'Password protection' }));
  const password = screen.getByLabelText('Password');
  expect(password).not.toHaveAttribute('minlength');
  expect(password).toHaveAttribute('placeholder', 'Choose a password');
  fireEvent.change(password, { target: { value: 'x' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(JSON.parse(state.api.mock.calls[0][1].body)).toMatchObject({ password: 'x' });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('requires a password when enabling protection', async () => {
  show(sharedCollection);
  fireEvent.click(screen.getByRole('switch', { name: 'Password protection' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    messages.shelf.collectionShareInvalidPassword,
  );
  expect(state.api).not.toHaveBeenCalled();
});

it('keeps disclosure spacing inside the animated height', () => {
  const css = readFileSync('styles/library.css', 'utf8');
  expect(css).toMatch(
    /\.collection-share-setting-row\s*{[^}]*column-gap:\s*var\(--space-surface\)[^}]*row-gap:\s*0/,
  );
  expect(css).toMatch(
    /\.collection-share-setting-details > \.motion-presence > \.motion-presence-body::before\s*{[^}]*height:\s*var\(--space-surface\)/,
  );
  expect(css).not.toMatch(
    /\.collection-share-setting-details > \.motion-presence(?: > \.motion-presence-body)?\s*{[^}]*(?:margin-top|padding-top)/,
  );
});

it('keeps an existing valid expiration unchanged when saving other settings', async () => {
  const existing = new Date(Date.now() + 172_800_000).toISOString();
  state.api.mockResolvedValue({
    collection: { ...sharedCollection, expiresAt: existing },
    shareUrl: 'https://pixb.test/c/x',
  });
  show({ ...sharedCollection, expiresAt: existing });
  expect(screen.getByRole('button', { name: /Link expiration: Keep current/i })).toBeVisible();
  chooseExpiration('7 days');
  expect(screen.getByRole('button', { name: 'Link expiration: 7 days' })).toBeVisible();
  chooseExpiration(/Keep current/i);
  expect(screen.getByRole('button', { name: /Link expiration: Keep current/i })).toBeVisible();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(JSON.parse(state.api.mock.calls[0][1].body)).toMatchObject({ expiresAt: existing });
});

it('treats a malformed stored expiration as never expiring', () => {
  show({ ...sharedCollection, expiresAt: 'not-a-date' });
  const trigger = screen.getByRole('button', { name: 'Link expiration: Never' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  expect(screen.queryByRole('menuitemradio', { name: /Keep current/i })).not.toBeInTheDocument();
  expect(screen.getByRole('menuitemradio', { name: 'Never' })).toHaveAttribute(
    'data-state',
    'checked',
  );
});

it('closes the expiration dropdown with Escape without closing the share dialog', async () => {
  const user = userEvent.setup();
  const { onClose } = show(sharedCollection);
  await user.click(screen.getByRole('button', { name: 'Link expiration: Never' }));
  expect(screen.getByRole('menu')).toBeVisible();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(screen.getByRole('dialog', { name: 'Sharing settings' })).toBeVisible();
  expect(onClose).not.toHaveBeenCalled();
});

it('rejects an expiration that becomes invalid while the settings stay open', async () => {
  const onSave = vi.fn();
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const renderForm = (expiresAt: string) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <CollectionShareSettingsForm
        collection={{ ...sharedCollection, expiresAt }}
        busy={false}
        onSave={onSave}
        onClose={vi.fn()}
      />
    </NextIntlClientProvider>
  );
  const { rerender } = render(renderForm(future));
  rerender(renderForm('not-a-date'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(screen.getByRole('alert')).toHaveTextContent(
    messages.shelf.collectionShareInvalidExpiration,
  );
  expect(onSave).not.toHaveBeenCalled();
});

it.each([
  ['7 days', 7 * 86_400_000],
  ['30 days', 30 * 86_400_000],
])('saves the %s relative expiration choice', async (label, duration) => {
  const now = new Date('2026-12-05T12:00:00.000Z');
  vi.useFakeTimers();
  vi.setSystemTime(now);
  state.api.mockResolvedValue({ collection: sharedCollection, shareUrl: 'https://pixb.test/c/x' });
  show(sharedCollection);
  chooseExpiration(label);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(JSON.parse(state.api.mock.calls[0][1].body)).toMatchObject({
    expiresAt: new Date(now.getTime() + duration).toISOString(),
  });
});

it('saves a custom duration and previews the calculated expiration', async () => {
  const now = new Date('2026-12-05T12:00:00.000Z');
  vi.useFakeTimers();
  vi.setSystemTime(now);
  state.api.mockResolvedValue({ collection: sharedCollection, shareUrl: 'https://pixb.test/c/x' });
  show(sharedCollection);
  chooseExpiration('Custom');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Duration' }), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Weeks' }));
  expect(screen.getByText(/^Expires /)).toBeVisible();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(JSON.parse(state.api.mock.calls[0][1].body)).toMatchObject({
    expiresAt: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
  });
});

it('clamps a custom calendar month to the last valid day', () => {
  const result = resolveShareExpiration(
    'custom',
    null,
    '1',
    'month',
    new Date('2027-01-31T12:30:00.000Z').getTime(),
  );
  expect(result?.toISOString()).toBe('2027-02-28T12:30:00.000Z');
});

it('rejects an invalid custom duration before a request', async () => {
  show(sharedCollection);
  chooseExpiration('Custom');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Duration' }), {
    target: { value: '0' },
  });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(screen.getByRole('alert')).toHaveTextContent(
    messages.shelf.collectionShareInvalidExpiration,
  );
  expect(state.api).not.toHaveBeenCalled();
});

it('retains a failed draft for retry and releases the busy state', async () => {
  state.api.mockRejectedValue(new Error('offline'));
  const { onClose } = show(sharedCollection);
  const downloads = screen.getByRole('switch', { name: 'Show download buttons' });
  fireEvent.click(downloads);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  expect(downloads).not.toBeChecked();
  expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.collectionShareFailed);
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(onClose).not.toHaveBeenCalled();
});

it('stays constant-size for a 1000-item collection with a fixed footer', async () => {
  state.api.mockResolvedValue({ collection: sharedCollection, shareUrl: '/c/public-token' });
  show({ ...sharedCollection, count: 1000 });
  expect(screen.queryByText('File order')).not.toBeInTheDocument();
  expect(state.api).not.toHaveBeenCalled();
  const save = screen.getByRole('button', { name: 'Save' });
  const footer = save.closest('.pixb-modal-footer');
  expect(footer).not.toBeNull();
  expect(footer?.closest('.dialog-scroll-body')).toBeNull();
  expect(footer?.previousElementSibling).toHaveClass('collection-share-settings-scroll');
  expect(footer?.previousElementSibling).toHaveClass('dialog-scroll-body');
  await act(async () => fireEvent.click(save));
  expect(state.api).toHaveBeenCalledTimes(1);
  expect(state.api).toHaveBeenCalledWith(
    '/api/v1/collections/3/share',
    expect.objectContaining({ method: 'PATCH' }),
  );
});

it('returns focus to the share button after the menu item that opened it is gone', async () => {
  function Harness() {
    const trigger = React.useRef<HTMLButtonElement>(null);
    const [menuOpen, setMenuOpen] = React.useState(true);
    const [open, setOpen] = React.useState(false);
    return (
      <NextIntlClientProvider locale="en" messages={messages}>
        <button ref={trigger}>Share menu</button>
        {menuOpen && (
          <button
            onClick={() => {
              setMenuOpen(false);
              setOpen(true);
            }}
          >
            Sharing settings item
          </button>
        )}
        {open && (
          <CollectionShareDialog
            collection={sharedCollection}
            returnFocusRef={trigger}
            onChange={vi.fn()}
            onClose={() => setOpen(false)}
          />
        )}
      </NextIntlClientProvider>
    );
  }
  render(<Harness />);
  const item = screen.getByRole('button', { name: 'Sharing settings item' });
  item.focus();
  fireEvent.click(item);
  expect(await screen.findByRole('dialog', { name: 'Sharing settings' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Share menu' })).toHaveFocus();
});

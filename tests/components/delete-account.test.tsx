// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';

const state = vi.hoisted(() => ({
  role: 'user',
  quota: null as { count: number } | null,
  replace: vi.fn(),
  refresh: vi.fn(),
  fetch: vi.fn(),
  search: '',
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: state.replace, refresh: state.refresh }),
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('@/lib/contexts/UserContext', async () => {
  const { createContext } = await import('react');
  const attributes = {
    username: 'sam',
    get role() {
      return state.role;
    },
    quota: { count: 1 },
  };
  return { default: createContext({ data: { id: '7', attributes } }) };
});
vi.mock('@/components/profile/UpdateProfile', () => ({ default: () => null }));
vi.mock('@/components/profile/UpdateProfilePicture', () => ({ default: () => null }));
vi.mock('@/components/shelf/ShelfUploads', () => ({
  useShelfUploads: () => ({ quota: state.quota, notify: vi.fn(), refresh: vi.fn() }),
}));
import { ShelfSettings } from '@/components/shelf/ShelfSettings';

const answer = (status: number, body: unknown = {}) => Response.json(body, { status });
beforeEach(() => {
  vi.clearAllMocks();
  state.role = 'user';
  state.search = '';
  state.quota = { count: 28 };
  window.history.replaceState(null, '', '/settings');
  vi.stubGlobal('fetch', state.fetch);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = ({ readOnly = false, locale = 'en' } = {}) =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? fr : en}>
      <ShelfSettings readOnly={readOnly} />
    </NextIntlClientProvider>,
  );
async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Delete my account' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Delete your account?' }));
  return {
    dialog,
    password: dialog.getByLabelText('Current password'),
    confirm: dialog.getByRole('button', { name: 'Delete my account' }),
  };
}

it('deletes the account with the current password, then leads to sign-in', async () => {
  const user = userEvent.setup();
  let finish!: (response: Response) => void;
  state.fetch.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  show();
  const { dialog, password, confirm } = await open(user);
  expect(password).toHaveFocus();
  const account = password.closest('form')?.querySelector('input[autocomplete="username"]');
  expect(account).toHaveValue('sam');
  expect(account).not.toBeVisible();
  expect(dialog.getByText(/your 28 files, your collections and your share links/)).toBeVisible();
  // Nothing is sent without a password.
  await user.click(confirm);
  expect(state.fetch).not.toHaveBeenCalled();
  await user.type(password, 'Current123!');
  await user.click(confirm);
  expect(state.fetch).toHaveBeenCalledExactlyOnceWith(
    '/api/v1/user',
    expect.objectContaining({
      method: 'DELETE',
      body: JSON.stringify({ current_password: 'Current123!' }),
    }),
  );
  // Neither a second click nor Escape can interfere while it runs.
  expect(confirm).toBeDisabled();
  await user.keyboard('{Escape}');
  finish(answer(200));
  await waitFor(() => expect(state.replace).toHaveBeenCalledWith('/login?deleted=1'));
  expect(confirm).toBeDisabled();
  expect(state.fetch).toHaveBeenCalledOnce();
});

it('explains a wrong password under the field, and lets it be corrected', async () => {
  const user = userEvent.setup();
  state.fetch.mockResolvedValueOnce(
    answer(403, { message: 'Invalid credentials.', code: 'forbidden' }),
  );
  state.fetch.mockResolvedValueOnce(answer(200));
  show();
  const { dialog, password, confirm } = await open(user);
  await user.type(password, 'Wrong123!');
  await user.click(confirm);
  expect(await dialog.findByText('Current password is incorrect.')).toBeVisible();
  expect(password).toHaveAttribute('aria-invalid', 'true');
  expect(password).toHaveFocus();
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  expect(password).toHaveValue('Wrong123!');
  expect(state.replace).not.toHaveBeenCalled();
  await user.clear(password);
  await user.type(password, 'Current123!');
  await user.click(confirm);
  await waitFor(() => expect(state.replace).toHaveBeenCalledOnce());
});

it.each([
  ['too many tries', () => Promise.resolve(answer(429)), en.common.apiErrorTooManyRequests],
  ['a server error', () => Promise.resolve(answer(500)), en.common.apiErrorRequestFailed],
  [
    'no connection',
    () => Promise.reject(new TypeError('offline')),
    en.common.apiErrorRequestFailed,
  ],
])('stays open and says so after %s', async (_case, respond, message) => {
  const user = userEvent.setup();
  state.fetch.mockImplementationOnce(respond);
  show();
  const { dialog, password, confirm } = await open(user);
  await user.type(password, 'Current123!');
  await user.click(confirm);
  expect(await dialog.findByRole('alert')).toHaveTextContent(message);
  expect(confirm).toBeEnabled();
  expect(state.replace).not.toHaveBeenCalled();
});

it('changes nothing when cancelled', async () => {
  const user = userEvent.setup();
  show();
  const { dialog } = await open(user);
  await user.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(state.fetch).not.toHaveBeenCalled();
});

it('is not offered to administrators, and cannot be used in a view-only demo', () => {
  state.role = 'admin';
  show();
  expect(screen.queryByRole('button', { name: 'Delete my account' })).not.toBeInTheDocument();
  cleanup();
  state.role = 'user';
  show({ readOnly: true });
  expect(screen.getByRole('button', { name: 'Delete my account' })).toBeDisabled();
});

it.each([
  ['en', { count: 0 }, 'Your account, your collections and your share links will'],
  ['en', null, 'Your account, your file, your collections'],
  ['fr', { count: 0 }, 'Votre compte, vos collections et vos liens de partage seront'],
  ['fr', { count: 2 }, 'Votre compte, vos 2 fichiers, vos collections'],
])('names what will be deleted (%s, %j)', async (locale, quota, text) => {
  const user = userEvent.setup();
  state.quota = quota;
  show({ locale });
  const messages = locale === 'fr' ? fr : en;
  await user.click(screen.getByRole('button', { name: messages.profile.deleteMyAccount }));
  expect(screen.getByText(new RegExp(text))).toBeVisible();
});

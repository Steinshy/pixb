// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';

vi.mock('@/lib/contexts/ThemeContext', () => ({
  useTheme: () => ({ themeMode: 'light', setTheme: vi.fn() }),
}));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/lib/utils/helpers', () => ({ showToast }));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('@/lib/contexts/UserContext', async () => {
  const { createContext } = await import('react');
  return {
    default: createContext({
      data: { attributes: { username: 'Alice', avatar: { small: '/avatar/signed/small' } } },
    }),
  };
});
import { AccountMenu } from '@/components/shelf/AccountMenu';
import UserContext from '@/lib/contexts/UserContext';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
function setup() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AccountMenu username="admin" />
      <button>Outside</button>
    </NextIntlClientProvider>,
  );
}

it('dismisses on outside clicks and Escape, and restores keyboard focus', async () => {
  const user = userEvent.setup();
  setup();
  const trigger = screen.getByRole('button', { name: 'Account menu' });
  await user.click(trigger);
  expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Outside' }));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('menu')).toBeTruthy();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(document.activeElement).toBe(trigger);
});

it('uses the current profile avatar and falls back to an initial if it cannot load', () => {
  setup();
  const trigger = screen.getByRole('button', { name: 'Account menu' });
  const image = trigger.querySelector('img');
  expect(image?.getAttribute('src')).toBe('/avatar/signed/small');
  fireEvent.error(image!);
  expect(trigger.querySelector('img')).toBeNull();
  expect(trigger.textContent).toBe('A');
});

it('falls back to the signed-in username without a loaded profile', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <UserContext.Provider value={{ data: null } as never}>
        <AccountMenu username="admin" />
      </UserContext.Provider>
    </NextIntlClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Account menu' });
  expect(trigger.querySelector('img')).toBeNull();
  expect(trigger.textContent).toBe('A');
});

it('signs out on the server before returning to the login page', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null));
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  setup();
  await user.click(screen.getByRole('button', { name: 'Account menu' }));
  await user.click(screen.getByRole('menuitem', { name: messages.shelf.logout }));
  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  expect(fetchMock).toHaveBeenCalledWith(
    '/auth/logout',
    expect.objectContaining({ method: 'POST' }),
  );
  expect(router.replace).toHaveBeenCalledWith('/login');
  expect(showToast).not.toHaveBeenCalled();
});

it.each([
  ['the server fails', () => Promise.resolve(new Response(null, { status: 500 }))],
  ['the connection drops', () => Promise.reject(new TypeError('offline'))],
])('says so, stays put and allows a retry when %s', async (_label, failure) => {
  const fetchMock = vi.fn().mockImplementationOnce(failure).mockResolvedValue(Response.json({}));
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  setup();
  const signOut = async () => {
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(screen.getByRole('menuitem', { name: messages.shelf.logout }));
  };
  await signOut();
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith(messages.shelf.requestFailed, 'danger'),
  );
  expect(router.replace).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  await signOut();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
});

it('offers a shared demo account its settings, with sign-out switched off', async () => {
  const user = userEvent.setup();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AccountMenu username="demo" demo />
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Account menu' }));
  expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const signOut = screen.getByRole('menuitem', { name: messages.shelf.logout });
  expect(signOut).toBeDisabled();
  fireEvent.click(signOut);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.getByRole('group', { name: messages.shelf.preferences })).toBeTruthy();
});

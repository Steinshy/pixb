// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
const state = vi.hoisted(() => ({
  api: vi.fn(),
  role: 'admin',
  refresh: vi.fn(),
  notify: vi.fn(),
  routerRefresh: vi.fn(),
  search: '',
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: state.routerRefresh }),
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('@/lib/contexts/UserContext', async () => {
  const { createContext } = await import('react');
  return {
    default: createContext({
      data: {
        id: '1',
        attributes: {
          get role() {
            return state.role;
          },
          quota: { count: 0 },
        },
      },
    }),
  };
});
vi.mock('@/components/profile/UpdateProfile', () => ({
  default: () => <div>Account profile</div>,
}));
vi.mock('@/components/profile/UpdateProfilePicture', () => ({ default: () => null }));
vi.mock('@/components/profile/UpdatePassword', () => ({ default: () => null }));
vi.mock('@/components/profile/SecuritySettings', () => ({
  default: () => <div>Security controls</div>,
}));
vi.mock('@/components/ui/primitives', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/primitives')>()),
  ToastProvider: () => null,
}));
vi.mock('@/components/shelf/ShelfUploads', async () => {
  const { createImportRun } = await import('@/components/shelf/imports/importRun');
  const importRun = createImportRun(() => {});
  return {
    useShelfUploads: () => ({ notify: state.notify, refresh: state.refresh, importRun }),
  };
});
vi.mock('@/components/shelf/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/shelf/api')>()),
  shelfApi: state.api,
  // It calls shelfApi inside its own module, which the line above cannot reach.
  currentPasswordApi: vi.fn((url: string, method: string, body: object) =>
    state.api(url, { method, body: JSON.stringify(body) }),
  ),
}));
import { currentPasswordApi, ShelfApiError } from '@/components/shelf/api';
import { ShelfSettings } from '@/components/shelf/ShelfSettings';
beforeEach(() => {
  state.role = 'admin';
  state.search = '';
  window.history.replaceState(null, '', '/settings');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens a linked tab and restores it when navigating back from the mobile picker', async () => {
  const user = userEvent.setup();
  window.history.replaceState(null, '', '/settings?tab=security&source=menu#settings');
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings initialTab="security" />
    </NextIntlClientProvider>,
  );
  expect(screen.getByRole('heading', { name: 'Security' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Account' }));
  expect(window.location.search).toBe('?tab=account&source=menu');
  expect(window.location.hash).toBe('#settings');
  expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
  window.history.back();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Security' })).toBeVisible());
});

it.each(['instance', 'users', 'unknown'])('falls back to Account for unavailable tab %s', (tab) => {
  state.role = 'user';
  state.api.mockClear();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings initialTab={tab} />
    </NextIntlClientProvider>,
  );
  expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
  expect(state.api).not.toHaveBeenCalled();
});

it('requires modal confirmation to sign out a session and keeps failures retryable', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockImplementation(async (_url, options) => {
    if (options?.method === 'DELETE') throw new Error('Offline');
    return {
      sessions: {
        data: [
          {
            id: 'other-session',
            attributes: {
              userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/161.0.0.0 Safari/537.36',
              ipAddress: '127.0.0.1',
              isCurrent: false,
              createdAt: '2026-10-30T12:00:00.000Z',
              readableLastActivityAt: 'Just now',
              lastActivityAt: '2026-11-02T12:00:00.000Z',
            },
          },
        ],
      },
      pagy: { pages: 1 },
    };
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Sessions' }));
  const signOut = await screen.findByRole('button', { name: 'Sign out this session' });
  await user.click(screen.getByText('Device details'));
  const fact = (label: string) => screen.getByText(label).nextElementSibling;
  expect(fact('Browser')).toHaveTextContent(/^Chrome 161$/);
  expect(fact('System')).toHaveTextContent(/^Linux$/);
  expect(fact('Signed in')).toHaveTextContent(/Oct 30, 2026/);
  expect(fact('Last active')).toHaveTextContent(/Nov 2, 2026/);
  expect(screen.queryByText(/Mozilla/)).not.toBeInTheDocument();
  await user.click(signOut);
  expect(screen.getByRole('dialog')).toHaveClass('mobile-sheet');
  expect(state.api.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(state.api.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  await user.click(signOut);
  await user.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out this session' }),
  );
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
    messages.shelf.requestFailed,
  );
  expect(state.api).toHaveBeenCalledWith('/api/v1/sessions/other-session', { method: 'DELETE' });
  expect(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out this session' }),
  ).toBeEnabled();
});

it('submits the themed expiry picker and permission rows and resets them for the next key', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockImplementation(async (_url, options) =>
    options?.method === 'POST'
      ? { encoded_token: 'test-key' }
      : { apiKeys: { data: [] }, pagy: { pages: 1 } },
  );
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'API keys' }));
  await user.click(await screen.findByRole('button', { name: 'Create API key' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveClass('mobile-sheet');
  await user.type(within(dialog).getByRole('textbox'), 'Desktop');
  await user.click(within(dialog).getByLabelText('Expires after'));
  expect(dialog).not.toContainElement(screen.getByRole('menu'));
  await user.click(screen.getByRole('menuitemradio', { name: 'Never' }));
  await user.click(within(dialog).getByRole('checkbox', { name: 'Read files' }));
  await user.click(within(dialog).getByRole('checkbox', { name: 'Delete files' }));
  await user.type(within(dialog).getByLabelText('Current password'), 'Current123!');
  await user.click(within(dialog).getByRole('button', { name: 'Create' }));
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith(
      '/api/v1/api_keys',
      expect.objectContaining({ method: 'POST' }),
    ),
  );
  const submitted = state.api.mock.calls.find(([, options]) => options?.method === 'POST');
  expect(JSON.parse(submitted![1].body).current_password).toBe('Current123!');
  expect(JSON.parse(submitted![1].body).api_key).toEqual({
    name: 'Desktop',
    expiration: 4,
    scopes: ['write', 'delete'],
  });
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.click(screen.getByRole('button', { name: 'Create API key' }));
  expect(screen.getByLabelText('Expires after')).toHaveTextContent('30 days');
  expect(screen.getByRole('checkbox', { name: 'Read files' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Delete files' })).not.toBeChecked();
});

it('keeps what was typed for a new key when the current password is wrong', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockResolvedValue({ apiKeys: { data: [] }, pagy: { pages: 1 } });
  const actual =
    await vi.importActual<typeof import('@/components/shelf/api')>('@/components/shelf/api');
  vi.mocked(currentPasswordApi).mockImplementationOnce(actual.currentPasswordApi);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ message: 'Invalid credentials.' }, { status: 403 })),
  );
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'API keys' }));
  await user.click(await screen.findByRole('button', { name: 'Create API key' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByRole('textbox'), 'Desktop');
  await user.click(dialog.getByRole('checkbox', { name: 'Delete files' }));
  const password = dialog.getByLabelText('Current password');
  expect(password).toHaveAttribute('autocomplete', 'current-password');
  await user.type(password, 'Wrong123!');
  await user.click(dialog.getByRole('button', { name: 'Create' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(
    messages.common.fieldValidation.current_password.invalid,
  );
  expect(password).toBeInvalid();
  expect(dialog.getByRole('textbox')).toHaveValue('Desktop');
  expect(dialog.getByRole('checkbox', { name: 'Delete files' })).toBeChecked();
  expect(dialog.getByLabelText('Expires after')).toHaveTextContent('30 days');
});

it('gives user creation password guidance, independent toggles, and specific server errors', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockImplementation(async (_url, options) => {
    if (options?.method === 'POST')
      throw Object.assign(new Error('Validation failed'), {
        status: 422,
        items: { email: ['has already been taken'] },
      });
    return { users: { data: [] }, pagy: { pages: 1 } };
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Users' }));
  await user.click(await screen.findByRole('button', { name: 'Create user' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('0 of 5 requirements met')).toBeInTheDocument();
  await user.type(within(dialog).getByLabelText('Username'), 'new_owner');
  await user.type(within(dialog).getByLabelText('Email'), 'owner@example.com');
  await user.click(within(dialog).getByRole('button', { name: messages.common.generate }));
  const password = (within(dialog).getByLabelText('Password') as HTMLInputElement).value;
  expect(password.length).toBeGreaterThanOrEqual(16);
  expect(within(dialog).getByLabelText('Confirm password')).toHaveValue(password);
  await user.click(within(dialog).getByRole('button', { name: 'Show password confirmation' }));
  expect(within(dialog).getByLabelText('Confirm password')).toHaveAttribute('type', 'text');
  expect(within(dialog).getByLabelText('Password')).toHaveAttribute('type', 'password');
  const role = within(dialog).getByLabelText('Role');
  expect(role).toHaveTextContent('User');
  await user.click(role);
  // Render above the dialog's scroll container so the options cannot be clipped.
  expect(dialog).not.toContainElement(screen.getByRole('menu'));
  expect(screen.getByRole('menuitemradio', { name: 'User' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await user.click(screen.getByRole('menuitemradio', { name: 'Admin' }));
  expect(role).toHaveTextContent('Admin');
  await user.click(role);
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Create' }));
  const submitted = state.api.mock.calls.find(([, options]) => options?.method === 'POST');
  expect(JSON.parse(submitted![1].body).user.role).toBe('admin');
  expect(JSON.parse(submitted![1].body).user.password).toBe(password);
  expect(JSON.parse(submitted![1].body).user.password_confirmation).toBe(password);
  const alert = await within(dialog).findByRole('alert');
  expect(alert).toHaveFocus();
  expect(
    within(alert).getByRole('link', { name: 'This email is already taken.' }),
  ).toBeInTheDocument();
  expect(dialog.querySelector('[name=email]')).toHaveAttribute('aria-invalid', 'true');
});

it('keeps the inherited installation address out of the editable override when saving an upload limit', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockImplementation(async (url, options) => {
    if (options?.method === 'PATCH')
      return {
        settings: { publicUrl: 'http://nas.local:3010', publicUrlOverride: '', maxUploadSize: 25 },
      };
    if (url === '/api/v1/instance')
      return {
        settings: {
          publicUrl: 'http://nas.local:3010',
          publicUrlOverride: '',
          installationUrl: 'http://nas.local:3010',
          maxUploadSize: 0,
        },
      };
    return { host: '', port: 587, user: '', from: '', secure: false };
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Server' }));
  expect(await screen.findByRole('link', { name: 'http://nas.local:3010' })).toHaveAttribute(
    'href',
    'http://nas.local:3010',
  );
  expect(screen.getByRole('radio', { name: 'Use the default address' })).toBeChecked();
  const limit = screen.getByRole('checkbox', { name: 'Limit the size of uploaded files' });
  expect(limit).not.toBeChecked();
  expect(limit).toHaveAccessibleDescription(
    'Control the maximum size of individual uploaded files.',
  );
  expect(screen.getByText('No file size limit is configured.')).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'Custom link address' })).toBeNull();
  expect(screen.queryByRole('spinbutton', { name: 'Maximum upload size' })).toBeNull();
  await user.click(screen.getByRole('radio', { name: 'Use a custom address' }));
  expect(screen.queryByRole('link', { name: 'http://nas.local:3010' })).toBeNull();
  const address = screen.getByRole('textbox', { name: 'Custom link address' });
  expect(address).toHaveValue('');
  await user.type(address, 'https://override.example');
  await user.click(screen.getByRole('radio', { name: 'Use the default address' }));
  expect(screen.getByText('http://nas.local:3010')).toBeVisible();
  await user.click(limit);
  const size = screen.getByRole('spinbutton', { name: 'Maximum upload size' });
  expect(size).toBeInvalid();
  fireEvent.click(limit);
  expect(size).toBeInTheDocument();
  expect(size).toBeDisabled();
  expect(screen.queryByRole('spinbutton', { name: 'Maximum upload size' })).toBeNull();
  expect(limit.closest('form')?.checkValidity()).toBe(true);
  fireEvent.click(limit);
  expect(size).toBeEnabled();
  await user.type(size, '0');
  expect(size).toBeInvalid();
  await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
  expect(state.api.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false);
  await user.clear(size);
  await user.type(size, '25');
  await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith(
      '/api/v1/instance',
      expect.objectContaining({ method: 'PATCH' }),
    ),
  );
  const payload = JSON.parse(
    state.api.mock.calls.find(([, options]) => options?.method === 'PATCH')![1].body,
  );
  expect(payload.settings).toMatchObject({ publicUrl: '', maxUploadSize: 25 });
});

it('saves the Immich address, shows it as the server kept it, and clears it', async () => {
  const user = userEvent.setup();
  let immichUrl = 'https://immich.example.com';
  state.api.mockReset();
  state.api.mockImplementation(async (url, options) => {
    if (url === '/api/v1/instance/immich')
      return { address: JSON.parse(options.body).address, version: '3.1.0' };
    if (options?.method === 'PATCH')
      immichUrl = JSON.parse(options.body).settings.immichUrl.replace(/\/$/, '');
    if (url === '/api/v1/instance')
      return {
        settings: {
          publicUrl: '',
          publicUrlOverride: '',
          installationUrl: '',
          maxUploadSize: 0,
          immichUrl,
        },
      };
    return { host: '', port: 587, user: '', from: '', secure: false };
  });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Server' }));
  const address = await screen.findByRole('textbox', { name: 'Immich address' });
  expect(address).toHaveValue('https://immich.example.com');
  expect(address).toHaveAccessibleDescription(messages.shelf.immichAddressHint);
  // A saved address that works says so to a screen reader only.
  expect(await screen.findByText(messages.shelf.immichWorks)).toHaveClass('sr-only');
  expect(screen.queryByText(messages.shelf.immichFound)).toBeNull();
  const save = screen.getAllByRole('button', { name: 'Save' })[0];
  await user.clear(address);
  // Without http:// too: the server chooses, not the browser.
  await user.type(address, '192.168.1.20:2283');
  expect(address).toBeValid();
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  await waitFor(() => expect(immichUrl).toBe('192.168.1.20:2283'));
  await user.clear(address);
  await user.type(address, 'http://nas.local:2283/');
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  await waitFor(() => expect(address).toHaveValue('http://nas.local:2283'));
  await user.clear(address);
  await user.click(save);
  await waitFor(() => expect(immichUrl).toBe(''));
  expect(address).toHaveValue('');
});

it('checks the Immich address while it is typed, and says on the field why it was not saved', async () => {
  const user = userEvent.setup();
  const refuse = (code: string) => {
    throw new ShelfApiError(code, 422);
  };
  const checked: string[] = [];
  let saving = () => refuse('unreachable');
  const settings = { publicUrl: '', publicUrlOverride: '', installationUrl: '', maxUploadSize: 0 };
  state.notify.mockReset();
  state.api.mockReset();
  state.api.mockImplementation(async (url, options) => {
    if (url === '/api/v1/instance/immich') {
      const { address } = JSON.parse(options.body);
      checked.push(address);
      if (address === '11111') refuse('invalidAddress');
      if (address === 'old') refuse('unsupportedVersion');
      return { address: `http://${address}`, version: '3.1.0' };
    }
    if (options?.method === 'PATCH') saving();
    if (url === '/api/v1/instance')
      return { settings: { ...settings, immichUrl: options ? 'http://nas:2283' : '' } };
    return { host: '', port: 587, user: '', from: '', secure: false };
  });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Server' }));
  const address = await screen.findByRole('textbox', { name: 'Immich address' });
  const save = screen.getAllByRole('button', { name: 'Save' })[0];
  // Nothing has changed yet.
  expect(save).toBeDisabled();
  await user.type(address, '11111');
  expect(save).toBeDisabled();
  expect(screen.getByText(messages.shelf.immichLooking)).toBeVisible();
  const invalid = messages.import.immich.error.invalidAddress.replace(
    '{example}',
    messages.shelf.immichAddressPlaceholder,
  );
  expect(await screen.findByText(invalid)).toBeVisible();
  expect(address).toBeInvalid();
  expect(save).toBeDisabled();
  expect(address).toHaveAccessibleDescription(expect.stringContaining(invalid));
  await user.clear(address);
  await user.type(address, 'old');
  await screen.findByText(messages.import.immich.error.unsupportedVersion);
  await user.clear(address);
  await user.type(address, 'nas:2283');
  await screen.findByText(messages.shelf.immichFound);
  expect(screen.queryByText(messages.shelf.immichWorks)).toBeNull();
  expect(address).toBeValid();
  expect(checked).toEqual(['11111', 'old', 'nas:2283']);

  await user.click(save);
  await screen.findByText(messages.shelf.immichNotFound);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(state.notify).not.toHaveBeenCalled();
  expect(save).toBeDisabled();
  await user.type(address, '{Backspace}4');
  await waitFor(() => expect(save).toBeEnabled());
  saving = () => refuse('invalidInput');
  await user.click(save);
  await screen.findByRole('alert');
  saving = () => undefined as never;
  await user.click(save);
  await waitFor(() => expect(address).toHaveValue('http://nas:2283'));
  expect(state.notify).toHaveBeenCalledOnce();
  // Saved: nothing is left to do, so the words go and the tick stays.
  await screen.findByText(messages.shelf.immichWorks);
  await waitFor(() => expect(screen.queryByText(messages.shelf.immichFound)).toBeNull());
  expect(save).toBeDisabled();
  await user.clear(address);
  expect(save).toBeEnabled();
});

it('keeps asking an Immich that is off, which holds back a new address but no other setting', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let on = false;
    state.api.mockReset();
    state.api.mockImplementation(async (url, options) => {
      if (url === '/api/v1/instance/immich') {
        if (!on) throw new ShelfApiError('unreachable', 422);
        return { address: 'http://nas', version: '3.1.0' };
      }
      if (url === '/api/v1/instance')
        return {
          settings: {
            publicUrl: '',
            publicUrlOverride: '',
            installationUrl: '',
            maxUploadSize: 5,
            immichUrl: options ? '' : 'http://nas',
          },
        };
      return { host: '', port: 587, user: '', from: '', secure: false };
    });
    render(settingsTree());
    fireEvent.click(screen.getByRole('button', { name: 'Server' }));
    const address = await screen.findByRole('textbox', { name: 'Immich address' });
    const save = screen.getAllByRole('button', { name: 'Save' })[0];
    const { unreachable } = messages.import.immich.error;
    await screen.findByText(unreachable);
    expect(save).toBeDisabled();
    const limit = screen.getByRole('checkbox', { name: 'Limit the size of uploaded files' });
    fireEvent.click(limit);
    expect(save).toBeEnabled();
    fireEvent.click(limit);
    expect(save).toBeDisabled();
    fireEvent.change(address, { target: { value: 'nas' } });
    fireEvent.click(limit);
    // Not the saved address any more, so it may be a typing mistake.
    await screen.findByText(messages.shelf.immichNotFound);
    expect(save).toBeDisabled();
    on = true;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText(messages.shelf.immichFound)).toBeVisible();
    expect(save).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});

it('lets the mobile picker leave a pending section without trapping Account or Security in loading', async () => {
  const user = userEvent.setup();
  state.api.mockImplementation(() => new Promise(() => {}));
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
    </NextIntlClientProvider>,
  );
  const picker = screen.getByRole('button', { name: 'Settings section' });
  const choose = async (name: string) => {
    await user.click(picker);
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(7);
    await user.click(screen.getByRole('menuitemradio', { name }));
  };
  await choose('Users');
  expect(screen.getByRole('heading', { name: 'Users', level: 2 })).toBeTruthy();
  expect(screen.getByText(messages.shelf.loading)).toBeTruthy();
  await choose('Account');
  expect(screen.getByText('Account profile')).toBeTruthy();
  expect(screen.queryByText(messages.shelf.loading)).toBeNull();
  await choose('Sessions');
  await choose('Security');
  expect(screen.getByText('Security controls')).toBeTruthy();
  expect(screen.queryByText(messages.shelf.loading)).toBeNull();
});

it('supports keyboard selection, Escape and clicking outside the themed menu', async () => {
  const user = userEvent.setup();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings />
      <button>Outside</button>
    </NextIntlClientProvider>,
  );
  const picker = screen.getByRole('button', { name: 'Settings section' });
  picker.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('menuitemradio', { name: 'Account' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  await user.keyboard('{ArrowDown}{Enter}');
  expect(screen.getByRole('heading', { name: 'Security', level: 2 })).toBeTruthy();
  await user.click(picker);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(document.activeElement).toBe(picker);
  await user.click(picker);
  await user.click(screen.getByRole('button', { name: 'Outside' }));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
});

const settingsTree = () => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <ShelfSettings />
  </NextIntlClientProvider>
);
it('requires a permission before creating a key and recovers when one is selected', async () => {
  state.api.mockReset();
  state.api.mockResolvedValue({ apiKeys: { data: [] }, pagy: { pages: 1 } });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'API keys' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Create API key' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Desktop' } });
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Read files' }));
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Upload and share files' }));
  expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled();
  expect(dialog.getByText(messages.shelf.keyPermissionsRequired)).toBeInTheDocument();
  fireEvent.submit(dialog.getByRole('textbox').closest('form')!);
  expect(state.api.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Read files' }));
  expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  fireEvent.change(dialog.getByLabelText('Current password'), {
    target: { value: 'Current123!' },
  });
  fireEvent.click(dialog.getByRole('button', { name: 'Create' }));
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith(
      '/api/v1/api_keys',
      expect.objectContaining({ method: 'POST' }),
    ),
  );
  const post = state.api.mock.calls.find(([, options]) => options?.method === 'POST')!;
  expect(JSON.parse(post[1].body).api_key.scopes).toEqual(['read']);
});
const member = (id: string, quotaLimit = 0) => ({
  id,
  attributes: {
    username: `member_${id}`,
    email: `member${id}@example.com`,
    role: 'user',
    quotaLimit,
  },
});

it.each(['key', 'createUser', 'editUser'] as const)(
  'cancels an unsaved %s dialog without creating or updating anything',
  async (kind) => {
    state.api.mockReset();
    state.api.mockImplementation(async () => ({
      users: { data: [member('2')] },
      apiKeys: { data: [] },
      pagy: { pages: 1 },
    }));
    render(settingsTree());
    fireEvent.click(screen.getByRole('button', { name: kind === 'key' ? 'API keys' : 'Users' }));
    const triggerName =
      kind === 'key' ? 'Create API key' : kind === 'createUser' ? 'Create user' : 'Edit user';
    fireEvent.click(await screen.findByRole('button', { name: triggerName }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(
      kind === 'key'
        ? within(dialog).getByRole('textbox')
        : within(dialog).getByLabelText('Username'),
      { target: { value: 'unsaved_name' } },
    );
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveAttribute('type', 'button');
    // The fields scroll; the actions stay in view below them.
    const actions = cancel.closest('.dialog-actions');
    expect(actions?.closest('.dialog-scroll-body')).toBeNull();
    expect(actions?.previousElementSibling).toHaveClass('dialog-scroll-body');
    fireEvent.click(cancel);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(state.api.mock.calls.some(([, options]) => options?.method)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    const reopened = screen.getByRole('dialog');
    const name =
      kind === 'key'
        ? within(reopened).getByRole('textbox')
        : within(reopened).getByLabelText('Username');
    expect(name).toHaveValue(kind === 'editUser' ? 'member_2' : '');
  },
);

it('edits users without changing an empty password and creates a valid user', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockImplementation(async (_url, options) =>
    options?.method ? {} : { users: { data: [member('1'), member('2', 10)] }, pagy: { pages: 1 } },
  );
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Users' }));
  await screen.findByText('member_2');
  expect(screen.getAllByRole('button', { name: 'Delete user' })).toHaveLength(1);
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit user' })[1]);
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Username'), {
    target: { value: 'updated_user' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const patch = state.api.mock.calls.find(([, options]) => options?.method === 'PATCH')!;
  expect(JSON.parse(patch[1].body).user).toEqual({
    username: 'updated_user',
    email: 'member2@example.com',
    quota: 10,
    role: 'user',
  });
  expect(state.notify).toHaveBeenCalledWith('User updated');
  expect(state.routerRefresh).toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Create user' }));
  const create = screen.getByRole('dialog');
  fireEvent.click(within(create).getByRole('button', { name: 'Create' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(messages.common.formReviewFields);
  fireEvent.click(within(alert).getAllByRole('link')[0]);
  expect(within(create).getByLabelText('Username')).toHaveFocus();
  await user.type(within(create).getByLabelText('Username'), 'new_member');
  await user.type(within(create).getByLabelText('Email'), 'new@example.com');
  await user.click(within(create).getByRole('button', { name: messages.common.generate }));
  fireEvent.click(within(create).getByRole('button', { name: 'Create' }));
  await waitFor(() => expect(state.notify).toHaveBeenCalledWith('User created'));
  expect(state.refresh).toHaveBeenCalled();
});

it('revokes dated and never-expiring keys with cancel and confirmation', async () => {
  state.api.mockReset();
  state.api.mockImplementation(async (_url, options) =>
    options?.method
      ? {}
      : {
          apiKeys: {
            data: [
              {
                id: '1',
                attributes: {
                  name: 'Desktop',
                  scopes: ['read'],
                  neverExpires: true,
                  expiresAt: '',
                },
              },
              {
                id: '2',
                attributes: { name: 'Phone', scopes: ['write'], expiresAt: '2030-01-01T00:00:00Z' },
              },
            ],
          },
          pagy: { pages: 1 },
        },
  );
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'API keys' }));
  const buttons = await screen.findAllByRole('button', { name: 'Revoke key' });
  fireEvent.click(buttons[0]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(buttons[1]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(buttons[0]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke key' }));
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith('/api/v1/api_keys/1', { method: 'DELETE' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('deletes another user after confirmation', async () => {
  state.api.mockReset();
  state.api.mockImplementation(async (_url, options) =>
    options?.method ? {} : { users: { data: [member('2')] }, pagy: { pages: 1 } },
  );
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Users' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete user' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete this user?' });
  expect(dialog).toHaveTextContent('member_2');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete user' }));
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith('/api/v1/users/2/delete', { method: 'DELETE' }),
  );
});

it('paginates API keys and retries failed sections', async () => {
  state.api.mockReset();
  state.api
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ apiKeys: { data: [] }, pagy: { pages: 2 } });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'API keys' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
  await waitFor(() => expect(state.api).toHaveBeenCalledWith('/api/v1/api_keys?page=2'));
  fireEvent.click(await screen.findByRole('button', { name: 'Previous page' }));
  await waitFor(() =>
    expect(state.api.mock.calls.filter(([url]) => url === '/api/v1/api_keys?page=1')).toHaveLength(
      3,
    ),
  );
});

it('updates all SMTP fields and custom instance address, then reports a save failure', async () => {
  state.api.mockReset();
  state.api.mockImplementation(async (url, options) => {
    if (options?.method === 'PATCH')
      return {
        settings: {
          publicUrl: 'https://photos.example.com',
          publicUrlOverride: 'https://photos.example.com',
          maxUploadSize: 0,
        },
      };
    if (options?.method) return {};
    if (url === '/api/v1/instance')
      return {
        settings: { publicUrl: '', publicUrlOverride: '', installationUrl: '', maxUploadSize: 0 },
      };
    return { host: '', port: 587, user: '', from: '', secure: false };
  });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Server' }));
  expect(await screen.findByText('None', { exact: true })).toBeVisible();
  expect(screen.queryByText(window.location.origin, { exact: true })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Use a custom address' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Custom link address' }), {
    target: { value: 'https://photos.example.com' },
  });
  fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith('/api/v1/instance', {
      method: 'PATCH',
      body: JSON.stringify({
        settings: { publicUrl: 'https://photos.example.com', maxUploadSize: 0, immichUrl: '' },
      }),
    }),
  );
  expect(screen.getByRole('textbox', { name: 'Custom link address' })).toHaveValue(
    'https://photos.example.com',
  );
  fireEvent.click(screen.getByText('Password recovery email', { exact: true }));
  for (const [label, value] of [
    ['SMTP host', 'smtp.example.com'],
    ['Port', '465'],
    ['SMTP username', 'mailer'],
    // Another server than the saved one, so nothing is kept.
    ['SMTP password', 'secret'],
    ['Sender address', 'photos@example.com'],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('checkbox', { name: messages.shelf.smtp_secure }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1]);
  await waitFor(() =>
    expect(state.api).toHaveBeenCalledWith('/api/v1/settings/smtp', {
      method: 'PUT',
      body: JSON.stringify({
        host: 'smtp.example.com',
        port: 465,
        user: 'mailer',
        from: 'photos@example.com',
        secure: true,
        pass: 'secret',
      }),
    }),
  );
  expect(state.notify).toHaveBeenCalledWith('Mail settings saved');
  state.api.mockRejectedValue(new Error('offline'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1]);
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.common.apiErrorRequestFailed);
});

describe('test email', () => {
  const saved = { host: 'smtp.example.com', port: 587, user: 'mailer', from: '', secure: false };
  const button = () => screen.getByRole('button', { name: messages.shelf.mailTest });
  const sender = () => screen.getByLabelText(messages.shelf.smtp_from);
  const tests = () => state.api.mock.calls.filter(([url]) => String(url).endsWith('/smtp/test'));
  const open = async (mail: object, answer: () => Promise<unknown>) => {
    state.api.mockReset();
    state.api.mockImplementation(async (url) => {
      if (url === '/api/v1/settings/smtp/test') return answer();
      return url === '/api/v1/instance' ? { settings: { maxUploadSize: 0 } } : mail;
    });
    render(settingsTree());
    fireEvent.click(screen.getByRole('button', { name: 'Server' }));
    fireEvent.click(await screen.findByText(messages.shelf.mailSettings, { exact: true }));
  };

  it('asks for a sender address before testing or saving', async () => {
    await open(saved, async () => ({ email: 'admin@example.com' }));
    fireEvent.click(button());
    expect(sender()).toBeInvalid();
    expect(screen.getByText(messages.shelf.mailSenderInvalid)).toBeVisible();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1]);
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.common.formReviewFields);
    expect(state.api.mock.calls.some(([, options]) => options?.method)).toBe(false);
    fireEvent.change(sender(), { target: { value: 'photos@example.com' } });
    expect(sender()).toBeValid();
    fireEvent.click(button());
    expect(await screen.findByText('Test email sent to admin@example.com')).toBeVisible();
    expect(JSON.parse(tests()[0][1]!.body as string).from).toBe('photos@example.com');
  });

  it('says why it failed, and can try again', async () => {
    const answers = [
      new ShelfApiError('mailFailed', 422, { problem: 'auth', detail: '535 bad login' }),
      new ShelfApiError('mailFailed', 422, { problem: 'unreachable' }),
      new Error('offline'),
    ];
    await open({ ...saved, from: 'photos@example.com' }, async () => {
      throw answers.shift();
    });
    fireEvent.click(button());
    expect(
      await screen.findByText(`${messages.shelf.mailProblem.auth} (535 bad login)`),
    ).toBeVisible();
    fireEvent.click(button());
    expect(await screen.findByText(messages.shelf.mailProblem.unreachable)).toBeVisible();
    fireEvent.click(button());
    expect(await screen.findByText(messages.common.apiErrorRequestFailed)).toBeVisible();
    expect(button()).toBeEnabled();
  });

  it('asks for the password again, on its field, when the server changed', async () => {
    const refusal = () => new ShelfApiError('invalidInput', 422, { pass: ['is required'] });
    const asked = messages.common.fieldValidation.pass.required;
    await open({ ...saved, from: 'photos@example.com' }, async () => {
      throw refusal();
    });
    const host = screen.getByLabelText(messages.shelf.smtp_host);
    const password = () => screen.getByLabelText(/^SMTP password/, { selector: 'input' });
    expect(screen.getByLabelText(messages.shelf.smtp_pass)).toBe(password());
    fireEvent.change(host, { target: { value: 'SMTP.example.com ' } });
    expect(screen.getByLabelText(messages.shelf.smtp_pass)).toBe(password());
    fireEvent.change(host, { target: { value: 'other.example.com' } });
    expect(screen.getByLabelText(messages.shelf.smtp_pass_new)).toBe(password());

    fireEvent.click(button());
    expect(await screen.findAllByText(asked)).toHaveLength(1);
    expect(password()).toBeInvalid();
    fireEvent.change(password(), { target: { value: 'x' } });
    await waitFor(() => expect(password()).toBeValid());

    state.api.mockRejectedValueOnce(refusal());
    const save = () => screen.getAllByRole('button', { name: 'Save' })[1];
    fireEvent.click(save());
    expect(await screen.findByText(asked, { selector: ':not(li)' })).toBeVisible();
    expect(password()).toBeInvalid();

    // Another failure says nothing about the password.
    state.api.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(save());
    await waitFor(() => expect(password()).toBeValid());

    // Saved: the new server is now the one the password belongs to.
    state.api.mockResolvedValueOnce({});
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByLabelText(messages.shelf.smtp_pass)).toBe(password()));
  });

  it('drops the answer when the settings changed meanwhile, and sends once at a time', async () => {
    let finish = (_: unknown) => {};
    await open({ ...saved, from: 'photos@example.com' }, () => new Promise((r) => (finish = r)));
    button().focus();
    fireEvent.click(button());
    fireEvent.click(button());
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(button()).toHaveFocus();
    expect(tests()).toHaveLength(1);
    fireEvent.change(sender(), { target: { value: 'other@example.com' } });
    expect(button()).not.toHaveAttribute('aria-disabled');
    await act(async () => finish({ email: 'admin@example.com' }));
    expect(screen.queryByText('Test email sent to admin@example.com')).toBeNull();
  });

  it('has nothing to test without a mail server', async () => {
    await open({ ...saved, host: '' }, async () => ({}));
    expect(button()).toBeDisabled();
  });
});

it.each(['/api/v1/instance', '/api/v1/settings/smtp'])(
  'does not expose editable configuration when %s fails, and recovers on retry',
  async (failedUrl) => {
    state.api.mockReset();
    let failed = true;
    state.api.mockImplementation(async (url) => {
      if (failed && url === failedUrl) throw new Error('offline');
      return url === '/api/v1/instance'
        ? {
            settings: {
              publicUrlOverride: 'https://photos.example.com',
              installationUrl: 'http://nas.local:3010',
              maxUploadSize: 25,
            },
          }
        : { host: 'smtp.example.com', port: 587, user: 'mailer', from: '', secure: false };
    });
    render(settingsTree());
    fireEvent.click(screen.getByRole('button', { name: 'Server' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.loadFailed);
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(state.api.mock.calls.some(([, options]) => options?.method)).toBe(false);
    failed = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('radio', { name: 'Use a custom address' })).toBeChecked();
    await waitFor(() => expect(screen.queryByText(messages.shelf.loadFailed)).toBeNull());
    expect(
      screen.getByRole('checkbox', { name: 'Limit the size of uploaded files' }),
    ).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Custom link address' })).toHaveValue(
      'https://photos.example.com',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Use the default address' }));
    expect(screen.getByText('http://nas.local:3010')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Custom link address' })).toBeNull();
    for (const save of screen.getAllByRole('button', { name: 'Save' })) {
      expect(save).toBeEnabled();
    }
  },
);

it('returns to an existing page after revoking the final key on page two', async () => {
  let removed = false;
  state.api.mockReset();
  state.api.mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE') {
      removed = true;
      return {};
    }
    return {
      apiKeys: {
        data:
          url.endsWith('page=2') && removed
            ? []
            : [
                {
                  id: url.endsWith('page=2') ? 'last' : 'first',
                  attributes: {
                    name: url.endsWith('page=2') ? 'Last key' : 'First key',
                    scopes: ['read'],
                    neverExpires: true,
                  },
                },
              ],
      },
      pagy: { pages: removed ? 1 : 2 },
    };
  });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'API keys' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
  await screen.findByText('Last key');
  fireEvent.click(screen.getByRole('button', { name: 'Revoke key' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke key' }));
  await screen.findByText('First key');
  expect(screen.queryByText('Last key')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Previous page' })).not.toBeInTheDocument();
});

it('shows the current session without a sign-out action and the stored activity label', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockResolvedValue({
    sessions: {
      data: [
        {
          id: 'this-session',
          attributes: {
            userAgent: 'External uploader',
            ipAddress: '10.0.0.2',
            isCurrent: true,
            createdAt: '2026-10-30T12:00:00.000Z',
            readableLastActivityAt: '5 minutes ago',
            lastActivityAt: null,
          },
        },
      ],
    },
    pagy: { pages: 1 },
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings initialTab="sessions" />
    </NextIntlClientProvider>,
  );
  expect(await screen.findByText(messages.shelf.sessionCurrent)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign out this session' })).toBeNull();
  await user.click(screen.getByText('Device details'));
  expect(screen.getByText('5 minutes ago')).toBeInTheDocument();
  // A device PixB can't name shows its own words instead of a guess.
  expect(screen.getByText('External uploader')).toBeInTheDocument();
  expect(screen.queryByText('System')).not.toBeInTheDocument();
});

it('explains when there are no sessions to list', async () => {
  state.api.mockReset();
  state.api.mockResolvedValue({ sessions: { data: [] }, pagy: { pages: 1 } });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings initialTab="sessions" />
    </NextIntlClientProvider>,
  );
  expect(await screen.findByText(messages.shelf.emptySessions)).toBeInTheDocument();
});

it.each([
  ['Sessions', '/api/v1/sessions'],
  ['Server', '/api/v1/instance'],
])('ignores a %s load that settles after leaving the section', async (name, path) => {
  const settle: Array<(fail: boolean) => void> = [];
  state.api.mockReset();
  state.api.mockImplementation(
    (url: string) =>
      new Promise((resolve, reject) =>
        settle.push((fail) =>
          fail
            ? reject(new Error('offline'))
            : resolve(
                url.startsWith(path)
                  ? {
                      sessions: { data: [] },
                      settings: { installationUrl: '', publicUrlOverride: null, maxUploadSize: 0 },
                      pagy: { pages: 1 },
                    }
                  : {},
              ),
        ),
      ),
  );
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(settle.length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
  await act(async () => settle.forEach((done) => done(false)));
  const first = settle.length;
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(settle.length).toBeGreaterThan(first));
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
  await act(async () => settle.slice(first).forEach((done) => done(true)));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('loads an instance without an address override or stored mail fields', async () => {
  state.api.mockReset();
  state.api.mockImplementation(async (url: string) =>
    url === '/api/v1/instance'
      ? { settings: { installationUrl: 'http://local', publicUrlOverride: null, maxUploadSize: 0 } }
      : {},
  );
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Server' }));
  const host = await screen.findByRole('textbox', { name: messages.shelf.smtp_host });
  expect(host).toHaveValue('');
});

it('restores Account for an unknown tab and ignores choosing the current section', async () => {
  const user = userEvent.setup();
  render(settingsTree());
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Account' }));
  expect(window.location.search).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Security' }));
  window.history.pushState(null, '', '/settings?tab=missing');
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
});

it('clears key field errors once corrected and closes the dialog with Escape', async () => {
  state.api.mockReset();
  state.api.mockImplementation(async (_url: string, options?: RequestInit) => {
    if (options?.method === 'POST')
      throw Object.assign(new Error('Validation failed'), {
        status: 422,
        items: { name: ['is invalid'] },
      });
    return { apiKeys: { data: [] }, pagy: { pages: 1 } };
  });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'API keys' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Create API key' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Desktop' } });
  fireEvent.change(dialog.getByLabelText('Current password'), {
    target: { value: 'Current123!' },
  });
  fireEvent.click(dialog.getByRole('button', { name: 'Create' }));
  expect(await dialog.findByRole('alert')).toBeInTheDocument();
  await userEvent.setup().click(dialog.getByLabelText('Expires after'));
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Laptop' } });
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('keeps other user errors when changing the role and closes the role menu on Escape', async () => {
  const user = userEvent.setup();
  state.api.mockReset();
  state.api.mockImplementation(async (_url: string, options?: RequestInit) => {
    if (options?.method === 'POST')
      throw Object.assign(new Error('Validation failed'), {
        status: 422,
        items: { email: ['has already been taken'], role: ['is invalid'] },
      });
    return { users: { data: [] }, pagy: { pages: 1 } };
  });
  render(settingsTree());
  fireEvent.click(screen.getByRole('button', { name: 'Users' }));
  await user.click(await screen.findByRole('button', { name: 'Create user' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText('Username'), 'member');
  await user.type(dialog.getByLabelText('Email'), 'member@example.com');
  await user.click(dialog.getByRole('button', { name: messages.common.generate }));
  await user.click(dialog.getByRole('button', { name: 'Create' }));
  expect(await dialog.findByRole('alert')).toBeInTheDocument();
  await user.click(dialog.getByLabelText('Role'));
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await user.click(dialog.getByLabelText('Role'));
  await user.click(screen.getByRole('menuitemradio', { name: messages.shelf.role_admin }));
  expect(dialog.getByRole('alert')).toBeInTheDocument();
});

it('keeps what administrators change for everyone apart from their own settings', async () => {
  const user = userEvent.setup();
  const show = () =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ShelfSettings />
      </NextIntlClientProvider>,
    );
  const own = ['Account', 'Security', 'Sessions', 'API keys', 'Import'];
  const names = (items: HTMLElement[]) => items.map((item) => item.textContent);
  show();
  const nav = within(screen.getByRole('navigation', { name: 'Settings' }));
  expect(names(nav.getAllByRole('button'))).toEqual([...own, 'Server', 'Users']);
  const group = within(nav.getByRole('group', { name: 'Administration' }));
  expect(names(group.getAllByRole('button'))).toEqual(['Server', 'Users']);
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  expect(names(screen.getAllByRole('menuitemradio'))).toEqual([...own, 'Server', 'Users']);
  expect(within(screen.getByRole('menu')).getByText('Administration')).toBeVisible();
  cleanup();

  // Everyone else only has their own, so there is nothing to tell apart.
  state.role = 'user';
  show();
  expect(names(within(screen.getByRole('navigation')).getAllByRole('button'))).toEqual(own);
  await user.click(screen.getByRole('button', { name: 'Settings section' }));
  expect(names(screen.getAllByRole('menuitemradio'))).toEqual(own);
  expect(screen.queryByText('Administration')).not.toBeInTheDocument();
});

it('lets a demo visitor browse every section without changing anything', async () => {
  const user = userEvent.setup();
  state.role = 'user';
  state.api.mockReset();
  state.api.mockResolvedValue({
    apiKeys: {
      data: [
        { id: '9', attributes: { name: 'Desktop', scopes: ['read'], expiresAt: '2027-01-01' } },
      ],
    },
    pagy: { pages: 2 },
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShelfSettings readOnly />
    </NextIntlClientProvider>,
  );
  for (const section of ['Server', 'Users'] as const)
    expect(screen.getByRole('button', { name: section })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'API keys' }));
  const create = await screen.findByRole('button', { name: 'Create API key' });
  expect(create).toBeDisabled();
  for (const button of within(create.closest('fieldset')!).getAllByRole('button'))
    expect(button).toBeDisabled();
  await user.click(create);
  expect(screen.queryByRole('dialog')).toBeNull();
  // Looking around still works: help opens and pages turn. (user-event skips everything in a
  // disabled fieldset, while browsers only disable its form controls.)
  fireEvent.click(screen.getByText(messages.shelf.uploaderInstructions));
  expect(screen.getByText(messages.shelf.uploaderExample)).toBeVisible();
  await user.click(screen.getByRole('button', { name: messages.shelf.nextPage }));
  await waitFor(() => expect(state.api).toHaveBeenCalledWith('/api/v1/api_keys?page=2'));
  expect(state.api.mock.calls.every(([, options]) => !options)).toBe(true);
});

const settings = (props: { initialTab?: string; readOnly?: boolean } = {}) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <ShelfSettings {...props} />
  </NextIntlClientProvider>
);
const importTab = () => screen.queryByRole('menuitemradio', { name: 'Import' });

it.each(['user', 'admin'])('offers the import to a %s', async (role) => {
  state.role = role;
  render(settings());
  await userEvent.click(screen.getByRole('button', { name: 'Settings section' }));
  expect(importTab()).toBeInTheDocument();
});

it('offers no import in the read-only demo, not even through a link', async () => {
  render(settings({ initialTab: 'import', readOnly: true }));
  expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Settings section' }));
  expect(importTab()).toBeNull();
});

it('switches to the import when a link to it is followed inside Settings', async () => {
  state.api.mockReset();
  state.api.mockResolvedValue({ immichUrl: '', import: null });
  const view = render(settings({ initialTab: 'security' }));
  expect(screen.getByRole('heading', { name: 'Security' })).toBeVisible();
  state.search = 'tab=import';
  view.rerender(settings({ initialTab: 'security' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Choose Google' }));
  expect(screen.getByRole('button', { name: /Drop your ZIP files here/ })).toBeVisible();
});

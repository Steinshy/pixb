// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SecuritySettings from '@/components/profile/SecuritySettings';
import messages from '@/messages/en.json';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(url.endsWith('/totp/status') ? { enabled: true } : { passkeys: [] }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function openDisable() {
  const user = userEvent.setup();
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <SecuritySettings />
    </NextIntlClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Disable' }));
  await screen.findByRole('dialog');
  return user;
}

it('moves focus to Enable once two-factor authentication is off', async () => {
  const user = await openDisable();
  await user.type(screen.getByPlaceholderText(messages.security.enterSixDigitCode), '123456');
  await user.click(screen.getByRole('button', { name: 'Disable' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enable' })).toHaveFocus());
});

it('returns focus to Disable when it is cancelled', async () => {
  const user = await openDisable();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Disable' })).toHaveFocus());
});

// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';

const state = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: state.refresh }) }));
vi.mock('@/components/shelf/AppearanceControls', () => ({ ThemeToggle: () => null }));
import { RecipientGate } from '@/components/shelf/RecipientGate';

function show(gateState: 'passwordRequired' | 'expired' = 'passwordRequired') {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RecipientGate kind="collection" state={gateState} uid="abcdefghijklmnopqrstuv" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true }) as MediaQueryList),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('retains a rejected password and stays retryable', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 401 }));
  show();
  const password = screen.getByLabelText('Password');
  fireEvent.change(password, { target: { value: 'not-the-password' } });
  await act(async () => fireEvent.submit(password.closest('form')!));
  expect(fetch).toHaveBeenCalledWith('/c/abcdefghijklmnopqrstuv/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'not-the-password' }),
  });
  expect(password).toHaveValue('not-the-password');
  expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.collectionUnlockFailed);
  expect(screen.getByRole('button', { name: 'Unlock collection' })).toBeEnabled();
  expect(state.refresh).not.toHaveBeenCalled();
});

it('shows rate limiting distinctly', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 429 }));
  show();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'quiet-passphrase' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Unlock collection' })));
  expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.collectionUnlockRateLimited);
});

it('refreshes into the expired state when expiration races with unlock', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('{"state":"expired"}', { status: 410 }));
  show();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'quiet-passphrase' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Unlock collection' })));
  expect(state.refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('blocks duplicate submissions and refreshes only after success resolves', async () => {
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  show();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'quiet-passphrase' } });
  const submit = screen.getByRole('button', { name: 'Unlock collection' });
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(state.refresh).not.toHaveBeenCalled();
  await act(async () => finish(new Response('{}', { status: 200 })));
  expect(state.refresh).toHaveBeenCalledOnce();
});

it('renders an expired state without a password form or collection metadata', () => {
  show('expired');
  expect(
    screen.getByRole('heading', { name: messages.shelf.collectionExpiredTitle }),
  ).toBeVisible();
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Unlock collection' })).not.toBeInTheDocument();
});

it('sends nothing without a password, and says when the connection drops', async () => {
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  show();
  const password = screen.getByLabelText('Password');
  await act(async () => fireEvent.submit(password.closest('form')!));
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(password, { target: { value: 'quiet-passphrase' } });
  await act(async () => fireEvent.submit(password.closest('form')!));
  expect(screen.getByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
  expect(screen.getByRole('button', { name: 'Unlock collection' })).toBeEnabled();
});

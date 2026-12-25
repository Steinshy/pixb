// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';

const navigation = vi.hoisted(() => ({
  router: { replace: vi.fn(), refresh: vi.fn() },
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('not-found');
  }),
}));
vi.mock('next/navigation', () => ({ ...navigation, useRouter: () => navigation.router }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: {} }));
const server = vi.hoisted(() => ({ setup: vi.fn(), auth: vi.fn() }));
vi.mock('@/lib/server/instance', () => ({
  getSetupStatus: server.setup,
  getInstanceSettings: async () => ({ publicUrl: '' }),
}));
vi.mock('@/lib/server/email', () => ({ isEmailConfigured: async () => false }));
vi.mock('@/lib/server/auth', async (original) => ({
  ...(await original<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: server.auth,
}));
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthnAutofill: async () => false,
  startAuthentication: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));
import AppSignInPage, { generateMetadata } from '@/app/(login)/login/app/page';

const challenge = 'c'.repeat(43),
  state = 's'.repeat(22);
const assign = vi.fn();
const fetchMock = vi.fn();
async function open(query: Record<string, unknown> = { challenge, state }, locale = 'en') {
  const page = await AppSignInPage({ searchParams: Promise.resolve(query) });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? fr : en}>
      {page}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  server.setup.mockResolvedValue({ required: false });
  server.auth.mockResolvedValue({ user: { username: 'alice' }, session: { id: 1n } });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', { ...window.location, assign });
  fetchMock.mockReset().mockImplementation(async () => Response.json({ code: 'one-time' }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the app sign-in page', () => {
  it('asks first, then hands the app a code and its own state', async () => {
    await open();
    expect(screen.getByRole('heading')).toHaveTextContent(en.shelf.appSignInTitle);
    expect(screen.getByText(/signed in as alice/)).toBeVisible();
    expect(screen.getByRole('link', { name: en.common.cancel })).toHaveAttribute('href', '/');
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: en.shelf.loginSubmit }));
    const link = `pixb://sign-in?code=one-time&state=${state}`;
    await waitFor(() => expect(assign).toHaveBeenCalledWith(link));
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/sessions/app/code',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ challenge }) }),
    );
    const again = screen.getByRole('link', { name: en.shelf.appSignInOpen });
    expect(again).toHaveAttribute('href', link);
    expect(again).toHaveFocus();
  });

  it('sends one request however often the button is pressed', async () => {
    let respond!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise((resolve) => (respond = resolve)));
    await open();
    await userEvent.click(screen.getByRole('button', { name: en.shelf.loginSubmit }));
    const busy = screen.getByRole('button', { name: en.shelf.working });
    expect(busy).toBeDisabled();
    await userEvent.click(busy);
    expect(fetchMock).toHaveBeenCalledOnce();
    respond(Response.json({ code: 'one-time' }));
    await waitFor(() => expect(assign).toHaveBeenCalledOnce());
  });

  it.each([
    ['the server fails', () => Promise.resolve(new Response(null, { status: 500 }))],
    ['the connection drops', () => Promise.reject(new TypeError('offline'))],
  ])('stays put and allows a retry when %s', async (_label, failure) => {
    fetchMock.mockImplementationOnce(failure);
    await open();
    await userEvent.click(screen.getByRole('button', { name: en.shelf.loginSubmit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.shelf.requestFailed);
    expect(assign).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: en.shelf.loginSubmit }));
    await waitFor(() => expect(assign).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('returns to the sign-in form when the browser session has ended', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: 'unauthorized' }, { status: 401 }));
    await open();
    await userEvent.click(screen.getByRole('button', { name: en.shelf.loginSubmit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.shelf.unauthorized);
    expect(navigation.router.refresh).toHaveBeenCalledOnce();
  });

  it('signs in first when needed, then comes back to the question', async () => {
    server.auth.mockResolvedValue(null);
    fetchMock.mockImplementation(async () => Response.json({ token: 'session' }));
    await open();
    await userEvent.type(screen.getByLabelText(en.shelf.loginLabel), 'alice');
    await userEvent.type(screen.getByLabelText(en.shelf.password), 'password');
    await userEvent.click(screen.getByRole('button', { name: en.shelf.loginSubmit }));
    await waitFor(() =>
      expect(navigation.router.replace).toHaveBeenCalledWith(
        `/login/app?challenge=${challenge}&state=${state}`,
      ),
    );
    expect(navigation.router.refresh).toHaveBeenCalledOnce();
  });

  it('speaks French', async () => {
    await open(undefined, 'fr');
    // toHaveTextContent turns the non-breaking space into a plain one, on one side only.
    expect(screen.getByRole('heading').textContent).toBe(fr.shelf.appSignInTitle);
    expect(screen.getByText(/compte alice/)).toBeVisible();
  });

  it.each([
    ['no details', {}],
    ['a bad challenge', { challenge: 'short', state }],
    ['a bad state', { challenge, state: 'https://elsewhere.test/?a=1' }],
    ['repeated details', { challenge: [challenge, challenge], state }],
  ])('is not found with %s', async (_label, query) => {
    await expect(open(query)).rejects.toThrow('not-found');
  });

  it('waits for PixB to be set up', async () => {
    server.setup.mockResolvedValue({ required: true });
    await expect(open()).rejects.toThrow('redirect:/setup');
    expect(await generateMetadata()).toEqual({ title: 'loginTitle' });
  });
});

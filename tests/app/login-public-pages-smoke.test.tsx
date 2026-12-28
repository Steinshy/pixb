// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirectMock = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
);
const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('not-found');
  }),
);
const getTranslationsMock = vi.hoisted(() => vi.fn());
const getSetupStatusMock = vi.hoisted(() => vi.fn());
const isEmailConfiguredMock = vi.hoisted(() => vi.fn());
const prismaMock = vi.hoisted(() => ({ setting: { findUnique: vi.fn() } }));

const translation = (key: string) => key;

vi.mock('next/navigation', () => ({ redirect: redirectMock, notFound: notFoundMock }));
vi.mock('next-intl/server', () => ({ getTranslations: getTranslationsMock }));
vi.mock('@/lib/server/instance', () => ({
  getSetupStatus: getSetupStatusMock,
  getInstanceSettings: async () => ({ publicUrl: '' }),
}));
vi.mock('@/lib/server/email', () => ({ isEmailConfigured: isEmailConfiguredMock }));
vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));
const getAuthMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server/auth', () => ({ getAuthFromRequest: getAuthMock }));
vi.mock('@/components/shelf/AuthForm', () => ({
  AuthForm: ({
    setup,
    emailConfigured,
    notice,
  }: {
    setup?: boolean;
    emailConfigured?: boolean;
    notice?: string;
  }) => (
    <div data-testid={setup ? 'setup' : 'login'}>
      {String(emailConfigured)} {notice}
    </div>
  ),
}));
vi.mock('@/components/public/ForgotPasswordForm', () => ({
  default: () => <div>forgot form</div>,
}));
vi.mock('@/components/shelf/AuthShell', () => ({
  AuthShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/components/public/RecoverForm', () => ({ default: () => <div>recover form</div> }));
vi.mock('@/components/public/ResetPasswordForm', () => ({ default: () => <div>reset form</div> }));
const visit = (query: { deleted?: string } = {}) => ({ searchParams: Promise.resolve(query) });
describe('login/public app pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTranslationsMock.mockResolvedValue(translation);
    getSetupStatusMock.mockResolvedValue({
      required: false,
      settings: { allowSignup: true, inviteOnly: true },
    });
    isEmailConfiguredMock.mockResolvedValue(true);
    getAuthMock.mockResolvedValue(null);
    prismaMock.setting.findUnique.mockResolvedValue({ value: 'false' });
    process.env.RECOVERY_MODE = 'true';
  });

  it('explains a shared collection that is gone', async () => {
    const missing = await import('@/app/(recipient)/c/[uid]/not-found');
    render(await missing.default());
    expect(screen.getByRole('heading')).toHaveTextContent('unavailable');
    expect(screen.getByText('sharedCollectionUnavailableHint')).toBeVisible();
    expect(screen.getByRole('link', { name: 'backLibrary' })).toHaveAttribute('href', '/');
  });

  it('renders login, setup, and password pages with metadata', async () => {
    const login = await import('@/app/(login)/login/page');
    const forgot = await import('@/app/(login)/forgot-password/page');
    const recover = await import('@/app/(login)/recover/page');
    const reset = await import('@/app/(login)/reset-password/page');
    const setup = await import('@/app/(login)/setup/page');

    render(await login.default(visit()));
    expect(screen.getByTestId('login')).toHaveTextContent(/^true$/);
    cleanup();
    render(await login.default(visit({ deleted: '1' })));
    expect(screen.getByTestId('login')).toHaveTextContent('deleteAccountSuccess');

    render(await forgot.default());
    expect(screen.getByText('forgot form')).toBeInTheDocument();

    render(await recover.default());
    expect(screen.getByText('recover form')).toBeInTheDocument();

    render(await reset.default());
    expect(screen.getByText('reset form')).toBeInTheDocument();

    getSetupStatusMock.mockResolvedValueOnce({ required: true, settings: {} });
    render(await setup.default());
    expect(screen.getByTestId('setup')).toBeInTheDocument();
  });

  it('exercises setup and password-recovery redirects', async () => {
    const login = await import('@/app/(login)/login/page');
    const forgot = await import('@/app/(login)/forgot-password/page');
    const recover = await import('@/app/(login)/recover/page');
    const setup = await import('@/app/(login)/setup/page');

    getSetupStatusMock.mockResolvedValueOnce({ required: true, settings: {} });
    await expect(login.default(visit())).rejects.toThrow('redirect:/setup');

    isEmailConfiguredMock.mockResolvedValueOnce(false);
    await expect(forgot.default()).rejects.toThrow('redirect:/login');

    process.env.RECOVERY_MODE = 'false';
    await expect(recover.default()).rejects.toThrow('redirect:/login');

    getSetupStatusMock.mockResolvedValueOnce({ required: false, settings: {} });
    await expect(setup.default()).rejects.toThrow('redirect:/login');
  });

  it('sends signed-in visitors home, closes used recovery, and requires email for resets', async () => {
    const login = await import('@/app/(login)/login/page');
    const recover = await import('@/app/(login)/recover/page');
    const reset = await import('@/app/(login)/reset-password/page');

    getAuthMock.mockResolvedValueOnce({ user: { id: 1n }, session: { id: 2n } });
    await expect(login.default(visit())).rejects.toThrow('redirect:/');

    prismaMock.setting.findUnique.mockResolvedValueOnce({ value: 'true' });
    await expect(recover.default()).rejects.toThrow('redirect:/login');
    expect(prismaMock.setting.findUnique).toHaveBeenCalledWith({
      where: { key: 'recovery.used' },
      select: { value: true },
    });

    isEmailConfiguredMock.mockResolvedValueOnce(false);
    await expect(reset.default()).rejects.toThrow('redirect:/login');
  });

  it.each([
    ['login', 'loginTitle'],
    ['setup', 'setupTitle'],
    ['forgot-password', 'forgotPasswordTitle'],
    ['recover', 'recoverTitle'],
    ['reset-password', 'resetPasswordTitle'],
  ])('titles the %s page from the meta translations', async (page, title) => {
    const { generateMetadata } = await import(/* @vite-ignore */ `@/app/(login)/${page}/page`);
    expect(await generateMetadata()).toEqual({ title });
    expect(getTranslationsMock).toHaveBeenCalledWith('meta');
  });

  it.each([
    ['@/app/not-found', 'pageNotFound', 'pageNotFoundHint'],
    ['@/app/(recipient)/s/[id]/not-found', 'unavailable', 'sharedFileUnavailableHint'],
  ])('renders %s with a way back to the library', async (path, heading, hint) => {
    const { default: NotFound } = await import(/* @vite-ignore */ path);
    render(await NotFound());
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'backLibrary' })).toHaveAttribute('href', '/');
    expect(getTranslationsMock).toHaveBeenCalledWith('shelf');
  });
});

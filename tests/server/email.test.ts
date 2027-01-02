import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locales } from '@/i18n/config';

const prismaMock = vi.hoisted(() => ({
  setting: {
    findMany: vi.fn(),
    upsert: vi.fn(),
  },
}));

const nodemailerMock = vi.hoisted(() => {
  const sendMailFn = vi.fn().mockResolvedValue({ messageId: 'test-id' });
  return {
    createTransport: vi.fn().mockReturnValue({ sendMail: sendMailFn }),
    sendMailFn,
  };
});

const loggerMock = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }));

vi.mock('@/lib/db/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('@/lib/server/logger', () => ({ logger: loggerMock }));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: nodemailerMock.createTransport,
  },
}));

const email = { subject: 'Subject', html: '<p>Body</p>', text: 'Body' };

const KEY = 'a-made-up-key-of-at-least-32-characters';

describe('email utility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;
    delete process.env.SMTP_SECURE;
    prismaMock.setting.findMany.mockResolvedValue([]);
    vi.stubEnv('ENCRYPTION_KEY', KEY);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('getSmtpConfig returns env-based config when SMTP_HOST is set', async () => {
    process.env.SMTP_HOST = 'smtp.test.com';
    process.env.SMTP_PORT = '465';
    process.env.SMTP_USER = 'user@test.com';
    process.env.SMTP_PASS = 'pass123';
    process.env.SMTP_FROM = 'noreply@test.com';
    process.env.SMTP_SECURE = 'true';

    const { getSmtpConfig } = await import('@/lib/server/email');
    const config = await getSmtpConfig();

    expect(config).toEqual({
      host: 'smtp.test.com',
      port: 465,
      user: 'user@test.com',
      pass: 'pass123',
      from: 'noreply@test.com',
      secure: true,
    });
  });

  it('getSmtpConfig falls back to DB settings', async () => {
    prismaMock.setting.findMany.mockResolvedValue([
      { key: 'smtp.host', value: 'db-smtp.test.com' },
      { key: 'smtp.port', value: '587' },
      { key: 'smtp.user', value: 'dbuser@test.com' },
      { key: 'smtp.pass', value: 'dbpass' },
      { key: 'smtp.from', value: 'dbfrom@test.com' },
      { key: 'smtp.secure', value: 'false' },
    ]);

    const { getSmtpConfig } = await import('@/lib/server/email');
    const config = await getSmtpConfig();

    expect(config).toEqual({
      host: 'db-smtp.test.com',
      port: 587,
      user: 'dbuser@test.com',
      pass: 'dbpass',
      from: 'dbfrom@test.com',
      secure: false,
    });
  });

  it('getSmtpConfig returns null when no config', async () => {
    prismaMock.setting.findMany.mockResolvedValue([]);

    const { getSmtpConfig } = await import('@/lib/server/email');
    const config = await getSmtpConfig();

    expect(config).toBeNull();
  });

  it('isEmailConfigured returns true when host is set', async () => {
    process.env.SMTP_HOST = 'smtp.test.com';

    const { isEmailConfigured } = await import('@/lib/server/email');
    expect(await isEmailConfigured()).toBe(true);
  });

  it('isEmailConfigured returns false when no config', async () => {
    prismaMock.setting.findMany.mockResolvedValue([]);

    const { isEmailConfigured } = await import('@/lib/server/email');
    expect(await isEmailConfigured()).toBe(false);
  });

  it('sendEmail sends via nodemailer', async () => {
    const { sendEmail } = await import('@/lib/server/email');
    const result = await sendEmail('to@test.com', email, {
      host: 'smtp.test.com',
      port: 587,
      user: 'user@test.com',
      pass: 'pass',
      from: 'from@test.com',
      secure: false,
    });

    expect(result).toBe(true);
    expect(nodemailerMock.createTransport).toHaveBeenCalledWith({
      host: 'smtp.test.com',
      port: 587,
      secure: false,
      dnsTimeout: 10_000,
      connectionTimeout: 10_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
      auth: { user: 'user@test.com', pass: 'pass' },
    });
    expect(nodemailerMock.sendMailFn).toHaveBeenCalledWith({
      from: 'from@test.com',
      to: 'to@test.com',
      ...email,
    });
  });

  it('sendEmail returns false when no config', async () => {
    prismaMock.setting.findMany.mockResolvedValue([]);

    const { sendEmail } = await import('@/lib/server/email');
    const result = await sendEmail('to@test.com', email);

    expect(result).toBe(false);
  });

  it('saveSmtpSettings upserts to DB', async () => {
    prismaMock.setting.upsert.mockResolvedValue({});

    const { saveSmtpSettings } = await import('@/lib/server/email');
    await saveSmtpSettings({
      host: 'smtp.new.com',
      port: 465,
      from: 'new@test.com',
      secure: true,
    });

    expect(prismaMock.setting.upsert).toHaveBeenCalledTimes(4);
  });
  it('uses defaults for optional database settings and survives a database failure', async () => {
    const { getSmtpConfig } = await import('@/lib/server/email');
    prismaMock.setting.findMany.mockResolvedValueOnce([{ key: 'smtp.host', value: 'relay.local' }]);
    expect(await getSmtpConfig()).toEqual({
      host: 'relay.local',
      port: 587,
      user: '',
      pass: '',
      from: '',
      secure: false,
    });
    prismaMock.setting.findMany.mockRejectedValueOnce(new Error('offline'));
    expect(await getSmtpConfig()).toBeNull();
  });
  it('does not send without a sender address, and logs why', async () => {
    process.env.SMTP_HOST = 'relay.local';
    process.env.SMTP_USER = 'mailer';
    const { sendEmail } = await import('@/lib/server/email');
    expect(await sendEmail('person@example.test', email)).toBe(false);
    expect(nodemailerMock.sendMailFn).not.toHaveBeenCalled();
    expect(loggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ reason: expect.stringContaining('sender address') }),
      expect.any(String),
    );
  });
  it.each([
    [
      'ESOCKET',
      'self-signed certificate; if the root CA',
      'certificate',
      'self-signed certificate',
    ],
    ['ETLS', 'certificate has expired', 'certificate', 'certificate has expired'],
    ['ESOCKET', 'SSL routines: wrong version number', 'tls', undefined],
    ['ESOCKET', '', 'unreachable', undefined],
    ['ETIMEDOUT', 'Greeting never received', 'unreachable', undefined],
    ['EDNS', 'getaddrinfo ENOTFOUND', 'unreachable', undefined],
  ])('explains %s "%s" as %s', async (code, message, problem, detail) => {
    const { explainMailError } = await import('@/lib/server/email');
    expect(explainMailError(Object.assign(new Error(message), { code }))).toEqual({
      problem,
      detail,
    });
  });
  it('sends without SMTP authentication and reports transport failures', async () => {
    const { sendEmail, sendPasswordResetEmail } = await import('@/lib/server/email');
    process.env.SMTP_HOST = 'relay.local';
    process.env.SMTP_FROM = 'photos@example.test';
    expect(
      await sendPasswordResetEmail('person@example.test', 'https://pixb.test/reset?token=test'),
    ).toBe(true);
    expect(nodemailerMock.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ auth: undefined }),
    );
    expect(nodemailerMock.sendMailFn).toHaveBeenCalledWith(
      expect.objectContaining({
        html: expect.stringContaining('https://pixb.test/reset?token=test'),
      }),
    );
    nodemailerMock.sendMailFn.mockRejectedValueOnce(new Error('SMTP unavailable'));
    expect(await sendEmail('person@example.test', email)).toBe(false);
    expect(loggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'mail.failed', reason: 'SMTP unavailable' }),
      expect.any(String),
    );
  });
  it('only saves explicitly supplied SMTP fields, including empty credentials', async () => {
    const { saveSmtpSettings } = await import('@/lib/server/email');
    await saveSmtpSettings({});
    expect(prismaMock.setting.upsert).not.toHaveBeenCalled();
    await saveSmtpSettings({ user: '', pass: 'new' });
    expect(prismaMock.setting.upsert).toHaveBeenCalledTimes(2);
    expect(prismaMock.setting.upsert).toHaveBeenCalledWith({
      where: { key: 'smtp.user' },
      update: { value: '' },
      create: { key: 'smtp.user', value: '' },
    });
  });
  describe('the saved mail password', () => {
    const rows = (pass: string) =>
      prismaMock.setting.findMany.mockResolvedValue([
        { key: 'smtp.host', value: 'relay.local' },
        { key: 'smtp.pass', value: pass },
      ]);
    const savedPass = () =>
      prismaMock.setting.upsert.mock.calls.find(([call]) => call.where.key === 'smtp.pass')?.[0]
        .update.value;

    it('is encrypted when saved, and read back', async () => {
      const { getSmtpConfig, saveSmtpSettings } = await import('@/lib/server/email');
      await saveSmtpSettings({ pass: 'mail-secret' });
      const stored = savedPass() as string;
      expect(stored).not.toContain('mail-secret');
      rows(stored);
      expect((await getSmtpConfig())?.pass).toBe('mail-secret');
    });

    it.each(['mail-secret', 'aa:bb:cc:dd'])(
      'saved as it is (%s) still works, and is encrypted on the next save',
      async (plain) => {
        rows(plain);
        const { getSmtpConfig, saveSmtpSettings } = await import('@/lib/server/email');
        expect((await getSmtpConfig())?.pass).toBe(plain);
        await saveSmtpSettings({ host: 'relay.local' });
        rows(savedPass() as string);
        expect(savedPass()).not.toBe(plain);
        expect((await getSmtpConfig())?.pass).toBe(plain);
      },
    );

    it('is kept as stored when left out and already encrypted, and removed when empty', async () => {
      const { saveSmtpSettings } = await import('@/lib/server/email');
      await saveSmtpSettings({ pass: 'mail-secret' });
      rows(savedPass() as string);
      prismaMock.setting.upsert.mockClear();
      await saveSmtpSettings({ host: 'relay.local' });
      expect(savedPass()).toBeUndefined();
      await saveSmtpSettings({ pass: '' });
      expect(savedPass()).toBe('');
    });

    it('is not opened just to tell whether email is set up', async () => {
      rows(`${'a'.repeat(32)}:${'b'.repeat(24)}:${'c'.repeat(32)}:dd`);
      const { isEmailConfigured } = await import('@/lib/server/email');
      expect(await isEmailConfigured()).toBe(true);
      expect(loggerMock.warn).not.toHaveBeenCalled();
      prismaMock.setting.findMany.mockRejectedValueOnce(new Error('database down'));
      expect(await isEmailConfigured()).toBe(false);
    });

    it('counts as missing when the key no longer opens it, without logging it', async () => {
      const { getSmtpConfig, saveSmtpSettings } = await import('@/lib/server/email');
      await saveSmtpSettings({ pass: 'mail-secret' });
      const stored = savedPass() as string;
      rows(stored);
      vi.stubEnv('ENCRYPTION_KEY', 'another-made-up-key-of-at-least-32-chars');
      expect((await getSmtpConfig())?.pass).toBe('');
      expect(loggerMock.warn).toHaveBeenCalledOnce();
      expect(JSON.stringify(loggerMock.warn.mock.calls)).not.toMatch(
        new RegExp(`mail-secret|${stored}`),
      );
    });
  });
  it.each([
    ['fr', 'PixB : réinitialiser le mot de passe', 'Ce lien expirera dans 24 heures.'],
    ['en', 'PixB: reset your password', 'This link will expire in 24 hours.'],
    ['unsupported', 'PixB: reset your password', 'This link will expire in 24 hours.'],
  ])('sends localized recovery instructions for %s', async (locale, subject, expiry) => {
    process.env.SMTP_HOST = 'relay.local';
    process.env.SMTP_FROM = 'photos@example.test';
    const { sendPasswordResetEmail } = await import('@/lib/server/email');
    const resetUrl = 'https://pixb.test/reset-password?token=example';
    expect(await sendPasswordResetEmail('person@example.test', resetUrl, locale)).toBe(true);
    expect(nodemailerMock.sendMailFn).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'person@example.test',
        subject,
        html: expect.stringContaining(expiry),
      }),
    );
    const { html, text } = nodemailerMock.sendMailFn.mock.calls[0][0];
    // The same words for mail apps that show plain text, with the whole link to copy.
    expect(text).toContain(resetUrl);
    expect(text).toContain(expiry);
    expect(html).toContain(`<html lang="${locale === 'fr' ? 'fr' : 'en'}">`);
    expect(html).not.toMatch(/<img|url\(/);
    expect(html).toContain(`href="${resetUrl}"`);
    expect(html).toContain(locale === 'fr' ? 'Réinitialiser le mot de passe' : 'Reset password');
    expect(html).toContain(locale === 'fr' ? 'Mot de passe oublié ?' : 'Forgot your password?');
    expect(html).toContain(locale === 'fr' ? 'vous pouvez ignorer' : 'you can ignore');
  });
  it.each(locales)(
    'writes in the language %s from the subject to the last line',
    async (locale) => {
      process.env.SMTP_HOST = 'relay.local';
      process.env.SMTP_FROM = 'photos@example.test';
      const { sendPasswordResetEmail } = await import('@/lib/server/email');
      const words = (await import(`../../messages/${locale}.json`)).default.passwordResetEmail;
      await sendPasswordResetEmail('person@example.test', 'https://pixb.test/reset', locale);
      const { subject, html, text } = nodemailerMock.sendMailFn.mock.calls[0][0];
      expect(subject).toBe(words.subject);
      expect(html).toContain(`<html lang="${locale}">`);
      for (const line of [words.title, words.expiry, words.ignore]) expect(text).toContain(line);
    },
  );
});

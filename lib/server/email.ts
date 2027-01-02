import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { createTranslator } from 'next-intl';

import { prisma } from '@/lib/db/prisma';
import { resolveLocale } from '@/i18n/locale';
import { emailLayout } from '@/lib/server/emailLayout';
import { decrypt, encrypt } from '@/lib/server/encryption';
import { logger } from '@/lib/server/logger';
import { parseBooleanInput } from '@/lib/utils/parseBoolean';
import { mailSender } from '@/lib/utils/validationPatterns';

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  secure: boolean;
};

const SMTP_SETTING_KEYS = {
  host: 'smtp.host',
  port: 'smtp.port',
  user: 'smtp.user',
  pass: 'smtp.pass',
  from: 'smtp.from',
  secure: 'smtp.secure',
} as const;

// A mail server that doesn't answer is given up on, long before the library's own ten minutes.
const TIMEOUTS = {
  dnsTimeout: 10_000,
  connectionTimeout: 10_000,
  greetingTimeout: 15_000,
  socketTimeout: 30_000,
};

/** Reads mail settings from a request. A blank password is left out: it means the saved one. */
export function parseSmtpInput(
  body: Record<string, unknown>,
): Omit<SmtpConfig, 'pass'> & { pass?: string } {
  return {
    host: body.host?.toString().trim() || '',
    port: parseInt(String(body.port)) || 587,
    user: body.user?.toString() || '',
    pass: body.pass?.toString() || undefined,
    from: body.from?.toString().trim() || '',
    secure: parseBooleanInput(body.secure),
  };
}

// The shape `encrypt` gives (salt:iv:tag:data). Anything else was saved as it is, before passwords
// were encrypted.
const ENCRYPTED = /^[0-9a-f]{32}:[0-9a-f]{24}:[0-9a-f]{32}:(?:[0-9a-f]{2})+$/;

function readStoredPassword(stored: string): string {
  if (!ENCRYPTED.test(stored)) return stored;
  try {
    return decrypt(stored);
  } catch (error) {
    logger.warn(
      { event: 'mail.password_unreadable', error },
      'The saved mail password cannot be read; enter it again in Settings',
    );
    return '';
  }
}

async function readSmtpSettings(): Promise<Map<string, string>> {
  const allKeys = Object.values(SMTP_SETTING_KEYS);
  // eslint-disable-next-line pixb/bounded-find-many -- one row per fixed SMTP setting key.
  const rows = await prisma.setting.findMany({
    where: { key: { in: allKeys } },
    select: { key: true, value: true },
  });
  return new Map(rows.map((r) => [r.key, r.value]));
}

/** The saved host and password, whatever the SMTP_* variables say. The password may be encrypted. */
export async function getStoredSmtpTarget(): Promise<{ host: string; pass: string }> {
  const map = await readSmtpSettings();
  return {
    host: map.get(SMTP_SETTING_KEYS.host) || '',
    pass: map.get(SMTP_SETTING_KEYS.pass) || '',
  };
}

/**
 * A saved password only goes to the server it was saved for. With the field left blank and another
 * host typed, it has to be entered again, or is dropped when there is no user name to use it with.
 */
export function savedPasswordFate(
  input: { host: string; user: string; pass?: string },
  saved: { host: string; pass: string } | null,
): 'keep' | 'ask' | 'drop' {
  if (input.pass || !input.host || !saved?.pass) return 'keep';
  if (saved.host.toLowerCase() === input.host.toLowerCase()) return 'keep';
  return input.user ? 'ask' : 'drop';
}

export async function getSmtpConfig(): Promise<SmtpConfig | null> {
  // Check env vars first
  if (process.env.SMTP_HOST) {
    return {
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
      from: process.env.SMTP_FROM || '',
      secure: process.env.SMTP_SECURE === 'true',
    };
  }

  // Fall back to DB settings
  try {
    const map = await readSmtpSettings();
    const host = map.get(SMTP_SETTING_KEYS.host) || '';

    if (!host) return null;

    return {
      host,
      port: parseInt(map.get(SMTP_SETTING_KEYS.port) || '587', 10),
      user: map.get(SMTP_SETTING_KEYS.user) || '',
      pass: readStoredPassword(map.get(SMTP_SETTING_KEYS.pass) || ''),
      from: map.get(SMTP_SETTING_KEYS.from) || '',
      secure: map.get(SMTP_SETTING_KEYS.secure) === 'true',
    };
  } catch {
    return null;
  }
}

export async function isEmailConfigured(): Promise<boolean> {
  // Only the host is read: every sign-in page asks, and has no use for the slow decryption.
  if (process.env.SMTP_HOST) return true;
  try {
    return !!(await getStoredSmtpTarget()).host;
  } catch {
    return false;
  }
}

function createTransporter(config: SmtpConfig): Transporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...TIMEOUTS,
    auth: config.user
      ? {
          user: config.user,
          pass: config.pass,
        }
      : undefined,
  });
}

type Email = { subject: string; html: string; text: string };

async function deliver(config: SmtpConfig, to: string, email: Email) {
  const from = mailSender(config);
  if (!from) throw new Error('The sender address is missing or invalid');
  await createTransporter(config).sendMail({ from, to, ...email });
}

export type MailProblem = 'auth' | 'certificate' | 'tls' | 'unreachable' | 'refused';

/** What went wrong while sending, and the mail server's own words when it gave any. */
export function explainMailError(error: unknown): { problem: MailProblem; detail?: string } {
  const { code, response, message } = error as {
    code?: string;
    response?: string;
    message: string;
  };
  if (code === 'EAUTH') return { problem: 'auth', detail: response };
  if (code === 'ESOCKET' || code === 'ETLS') {
    if (/certificate|altnames/i.test(message))
      return { problem: 'certificate', detail: message.split(';')[0] };
    if (/ssl|tls/i.test(message)) return { problem: 'tls', detail: response };
  }
  if (response) return { problem: 'refused', detail: response };
  return { problem: 'unreachable' };
}

export async function sendEmail(to: string, email: Email, config?: SmtpConfig): Promise<boolean> {
  const smtpConfig = config || (await getSmtpConfig());
  if (!smtpConfig) return false;

  try {
    await deliver(smtpConfig, to, email);
    return true;
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    logger.error({ event: 'mail.failed', code, reason: message }, 'Email could not be sent');
    return false;
  }
}

async function emailTranslator<N extends 'passwordResetEmail' | 'testEmail'>(
  namespace: N,
  preference?: string,
) {
  const locale = resolveLocale(preference, null);
  const messages = (await import(`../../messages/${locale}.json`)).default;
  return { locale, t: createTranslator({ locale, messages, namespace }) };
}

/** Unlike other mail, a failure is thrown, so the administrator can be told what is wrong. */
export async function sendTestEmail(
  to: string,
  config: SmtpConfig,
  preference?: string,
): Promise<void> {
  const { locale, t } = await emailTranslator('testEmail', preference);
  await deliver(config, to, {
    subject: t('subject'),
    ...emailLayout({ locale, title: t('title'), notes: [t('body')] }),
  });
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  preference?: string,
): Promise<boolean> {
  const { locale, t } = await emailTranslator('passwordResetEmail', preference);
  return sendEmail(to, {
    subject: t('subject'),
    ...emailLayout({
      locale,
      title: t('title'),
      action: { label: t('button'), url: resetUrl },
      notes: [t('expiry'), t('ignore')],
    }),
  });
}

/** A `pass` left out keeps the saved password; an empty one removes it. */
export async function saveSmtpSettings(config: Partial<SmtpConfig>): Promise<void> {
  const updates: Array<[string, string]> = [];

  if (config.host !== undefined) updates.push([SMTP_SETTING_KEYS.host, config.host]);
  if (config.port !== undefined) updates.push([SMTP_SETTING_KEYS.port, String(config.port)]);
  if (config.user !== undefined) updates.push([SMTP_SETTING_KEYS.user, config.user]);
  let { pass } = config;
  if (pass === undefined) {
    // One saved before passwords were encrypted is encrypted now.
    const stored = (await readSmtpSettings()).get(SMTP_SETTING_KEYS.pass);
    if (stored && !ENCRYPTED.test(stored)) pass = stored;
  }
  if (pass !== undefined) updates.push([SMTP_SETTING_KEYS.pass, pass && encrypt(pass)]);
  if (config.from !== undefined) updates.push([SMTP_SETTING_KEYS.from, config.from]);
  if (config.secure !== undefined) updates.push([SMTP_SETTING_KEYS.secure, String(config.secure)]);

  await Promise.all(
    updates.map(([key, value]) =>
      prisma.setting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      }),
    ),
  );
}

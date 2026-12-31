import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { createTranslator } from 'next-intl';

import { prisma } from '@/lib/db/prisma';
import { resolveLocale } from '@/i18n/locale';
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
    const allKeys = Object.values(SMTP_SETTING_KEYS);
    // eslint-disable-next-line pixb/bounded-find-many -- one row per fixed SMTP setting key.
    const rows = await prisma.setting.findMany({
      where: { key: { in: allKeys } },
      select: { key: true, value: true },
    });

    const map = new Map(rows.map((r) => [r.key, r.value]));
    const host = map.get(SMTP_SETTING_KEYS.host) || '';

    if (!host) return null;

    return {
      host,
      port: parseInt(map.get(SMTP_SETTING_KEYS.port) || '587', 10),
      user: map.get(SMTP_SETTING_KEYS.user) || '',
      pass: map.get(SMTP_SETTING_KEYS.pass) || '',
      from: map.get(SMTP_SETTING_KEYS.from) || '',
      secure: map.get(SMTP_SETTING_KEYS.secure) === 'true',
    };
  } catch {
    return null;
  }
}

export async function isEmailConfigured(): Promise<boolean> {
  const config = await getSmtpConfig();
  return config !== null && !!config.host;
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

async function deliver(config: SmtpConfig, to: string, subject: string, html: string) {
  const from = mailSender(config);
  if (!from) throw new Error('The sender address is missing or invalid');
  await createTransporter(config).sendMail({ from, to, subject, html });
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

export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  config?: SmtpConfig,
): Promise<boolean> {
  const smtpConfig = config || (await getSmtpConfig());
  if (!smtpConfig) return false;

  try {
    await deliver(smtpConfig, to, subject, html);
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
  return createTranslator({ locale, messages, namespace });
}

const emailLayout = (content: string) => `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <h2 style="color: #333;">PixB</h2>
      ${content}
    </div>
  `;

/** Unlike other mail, a failure is thrown, so the administrator can be told what is wrong. */
export async function sendTestEmail(
  to: string,
  config: SmtpConfig,
  preference?: string,
): Promise<void> {
  const t = await emailTranslator('testEmail', preference);
  await deliver(config, to, t('subject'), emailLayout(`<p>${t('body')}</p>`));
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  preference?: string,
): Promise<boolean> {
  const t = await emailTranslator('passwordResetEmail', preference);
  const subject = t('subject');
  const html = emailLayout(`
      <p>${t('instructions')}</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="background-color: #006FEE; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">
          ${t('button')}
        </a>
      </p>
      <p style="color: #666; font-size: 14px;">${t('expiry')}</p>
      <p style="color: #666; font-size: 14px;">${t('ignore')}</p>
  `);

  return sendEmail(to, subject, html);
}

export async function saveSmtpSettings(config: Partial<SmtpConfig>): Promise<void> {
  const updates: Array<[string, string]> = [];

  if (config.host !== undefined) updates.push([SMTP_SETTING_KEYS.host, config.host]);
  if (config.port !== undefined) updates.push([SMTP_SETTING_KEYS.port, String(config.port)]);
  if (config.user !== undefined) updates.push([SMTP_SETTING_KEYS.user, config.user]);
  if (config.pass !== undefined && config.pass !== '')
    updates.push([SMTP_SETTING_KEYS.pass, config.pass]);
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

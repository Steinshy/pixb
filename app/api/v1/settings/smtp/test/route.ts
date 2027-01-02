import { jsonOk, parseJsonBody, requireApiAdmin, validationError } from '@/lib/server/api';
import {
  explainMailError,
  getSmtpConfig,
  parseSmtpInput,
  savedPasswordFate,
  sendTestEmail,
} from '@/lib/server/email';
import { withAppRouteLogger } from '@/lib/server/logger';
import { mailSender } from '@/lib/utils/validationPatterns';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Sends the administrator a test email with settings that may not be saved yet. */
export const POST = withAppRouteLogger(async (request: Request) => {
  const auth = await requireApiAdmin(request);
  if (auth instanceof Response) return auth;
  const input = parseSmtpInput((await parseJsonBody<Record<string, unknown>>(request)) ?? {});
  if (!input.host) return validationError({ host: ['is required'] });
  if (!mailSender(input)) return validationError({ from: ['is invalid'] });
  const saved = input.pass ? null : await getSmtpConfig();
  if (savedPasswordFate(input, saved) === 'ask') return validationError({ pass: ['is required'] });
  const pass = input.pass ?? saved?.pass ?? '';
  const { email, locale } = auth.user;
  try {
    await sendTestEmail(email, { ...input, pass }, locale);
    return jsonOk({ email });
  } catch (error) {
    const { problem, detail } = explainMailError(error);
    // 422 like the Immich check: proxies replace a 502.
    return jsonOk(
      {
        message: 'The test email could not be sent',
        code: 'mailFailed',
        items: { problem, detail },
      },
      422,
    );
  }
});

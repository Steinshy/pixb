import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { MailProblem } from '@/lib/server/email';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/utils/apiErrorMessages';
import { shelfApi, ShelfApiError } from '../api';
import type { Mail } from './types';

type Result = { state: 'sent' | 'failed'; text: string; passwordError?: string };

/** Sends a test email with the settings as typed, and says in words how it went. */
export function useMailTest() {
  const t = useTranslations('shelf'),
    tc = useTranslations('common');
  const [testing, setTesting] = useState(false),
    [result, setResult] = useState<Result | null>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const explain = (cause: unknown) => {
    if (!(cause instanceof ShelfApiError) || cause.code !== 'mailFailed')
      return getApiErrorMessage(cause, tc, 'apiErrorRequestFailed');
    const { problem, detail } = cause.items as { problem: MailProblem; detail?: string };
    const reason = t(`mailProblem.${problem}`);
    return detail ? `${reason} (${detail})` : reason;
  };
  /** An answer about settings that have changed since says nothing about the new ones. */
  const reset = () => {
    current.current?.abort();
    current.current = null;
    setTesting(false);
    setResult(null);
  };
  const test = async (mail: Mail) => {
    reset();
    const run = new AbortController();
    current.current = run;
    setTesting(true);
    const outcome = await shelfApi<{ email: string }>('/api/v1/settings/smtp/test', {
      method: 'POST',
      body: JSON.stringify(mail),
      signal: run.signal,
    }).then<Result, Result>(
      ({ email }) => ({ state: 'sent', text: t('mailTestSent', { email }) }),
      (cause) => {
        // Said on the password field, not a second time below.
        const passwordError = getApiFieldErrors(cause, tc).pass;
        return { state: 'failed', text: passwordError ? '' : explain(cause), passwordError };
      },
    );
    if (run.signal.aborted) return;
    setTesting(false);
    setResult(outcome);
  };
  return { testing, result, test, reset };
}

'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/utils/apiErrorMessages';
import type { SubmitForm } from './types';

// Shared submit flow: validate, run the task, turn failures into form and field errors.
export function useSettingsForm(setError: (message: string) => void) {
  const tc = useTranslations('common');
  const [busy, setBusy] = useState(false),
    [attempt, setAttempt] = useState(0),
    [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const submit: SubmitForm = async (e, task, validate) => {
    e.preventDefault();
    setAttempt((value) => value + 1);
    setError('');
    const values = Object.fromEntries(new FormData(e.currentTarget).entries());
    const issues = validate?.(values) ?? {};
    setFieldErrors(issues);
    if (Object.keys(issues).length) {
      setError(tc('formReviewFields'));
      return;
    }
    setBusy(true);
    try {
      await task(values);
    } catch (cause) {
      const fields = getApiFieldErrors(cause, tc);
      setFieldErrors(fields);
      setError(
        Object.keys(fields).length
          ? tc('formReviewFields')
          : getApiErrorMessage(cause, tc, 'apiErrorRequestFailed'),
      );
    } finally {
      setBusy(false);
    }
  };
  return { busy, setBusy, attempt, fieldErrors, setFieldErrors, submit };
}

'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/utils/apiErrorMessages';
import { validateAccountForm } from '@/lib/utils/accountValidation';
import { ArrowRight, Fingerprint } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { FormError } from '@/components/ui/FormError';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { AuthFields } from './AuthFields';
import { useAuthPasskey, type AuthBusy } from './useAuthPasskey';
export function AuthForm({
  setup = false,
  emailConfigured = false,
  destination = '/',
  notice,
}: {
  setup?: boolean;
  emailConfigured?: boolean;
  /** Where a completed sign-in leads. */
  destination?: string;
  /** What just happened, for someone sent here by it. */
  notice?: string;
}) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common'),
    tv = useTranslations('validation'),
    router = useRouter();
  const [busy, setBusy] = useState<AuthBusy>(null),
    [error, setError] = useState(''),
    [challenge, setChallenge] = useState(''),
    [recovery, setRecovery] = useState(false),
    [fieldErrors, setFieldErrors] = useState<Record<string, string>>({}),
    [attempt, setAttempt] = useState(0);
  const passkey = useAuthPasskey({
    setup,
    challenge,
    destination,
    setBusy,
    setError,
    bumpAttempt: () => setAttempt((value) => value + 1),
  });
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAttempt((value) => value + 1);
    setError('');
    const values = Object.fromEntries(new FormData(e.currentTarget));
    const issues = setup ? validateAccountForm(values, tv) : {};
    setFieldErrors(issues);
    if (Object.keys(issues).length) {
      setError(tc('formReviewFields'));
      return;
    }
    setBusy('password');
    try {
      const url = setup
        ? '/api/v1/setup'
        : challenge
          ? '/api/v1/sessions/verify-totp'
          : '/api/v1/sessions';
      const body = setup
        ? { admin: values }
        : challenge
          ? { challenge, code: String(values.code).replace(/-/g, ''), is_recovery: recovery }
          : { user: { login: values.login, password: values.password } };
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        const fields = getApiFieldErrors(data, tc);
        const knownFields = Object.fromEntries(
          Object.entries(fields).filter(([key]) =>
            ['username', 'email', 'password', 'password_confirmation'].includes(key),
          ),
        );
        setFieldErrors(knownFields);
        setError(
          Object.keys(knownFields).length
            ? tc('formReviewFields')
            : getApiErrorMessage({ ...data, status: response.status }, tc, 'apiErrorRequestFailed'),
        );
        return;
      }
      if (data.requires_totp) {
        setChallenge(data.challenge);
        return;
      }
      router.replace(setup ? '/welcome' : destination);
      router.refresh();
    } catch {
      setError(t('requestFailed'));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="auth-form-panel">
      <div className="auth-form-heading">
        <h1>{t(setup ? 'setupTitle' : challenge ? 'verifyIdentity' : 'loginTitle')}</h1>
        {notice && !challenge && <p role="status">{notice}</p>}
        {setup && <p>{t('setupIntro')}</p>}
        {challenge && <p>{t(recovery ? 'recoveryIntro' : 'verificationIntro')}</p>}
      </div>
      <form
        className="shelf-form auth-form"
        onSubmit={submit}
        aria-busy={!!busy}
        noValidate={setup}
        onChange={(event) => {
          // Every form control here is an input.
          const { name } = event.target as unknown as HTMLInputElement;
          if (!fieldErrors[name]) return;
          const remaining = { ...fieldErrors };
          delete remaining[name];
          setFieldErrors(remaining);
          if (!Object.keys(remaining).length) setError('');
        }}
      >
        {error && (
          <FormError message={error} key={attempt}>
            {Object.keys(fieldErrors).length > 0 && (
              <ul>
                {Object.entries(fieldErrors).map(([field, message]) => (
                  <li key={field}>
                    <a
                      href={`#auth-${field}`}
                      onClick={() => document.getElementById(`auth-${field}`)?.focus()}
                    >
                      {message}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </FormError>
        )}
        <AuthFields
          setup={setup}
          challenge={challenge}
          recovery={recovery}
          onToggleRecovery={() => setRecovery((v) => !v)}
          emailConfigured={emailConfigured}
          busy={!!busy}
          fieldErrors={fieldErrors}
          onPasswordValuesChange={() => {
            const remaining = { ...fieldErrors };
            delete remaining.password;
            delete remaining.password_confirmation;
            setFieldErrors(remaining);
            if (!Object.keys(remaining).length) setError('');
          }}
        />
        <ActionButton
          className="auth-submit"
          primary
          type="submit"
          disabled={!!busy}
          aria-busy={busy === 'password' || undefined}
        >
          {busy === 'password'
            ? t('working')
            : t(setup ? 'setupSubmit' : challenge ? 'verify' : 'loginSubmit')}
          {busy === 'password' ? <LoadingMark size={20} /> : <ArrowRight size={17} />}
        </ActionButton>
        {!setup && !challenge && (
          <>
            <div className="auth-divider" aria-hidden="true">
              <span>{tc('or')}</span>
            </div>
            <ActionButton
              className="auth-passkey"
              disabled={!!busy}
              aria-busy={busy === 'passkey' || undefined}
              onClick={() => void passkey()}
            >
              {busy === 'passkey' ? <LoadingMark size={20} /> : <Fingerprint size={19} />}
              {t(busy === 'passkey' ? 'passkeyWaiting' : 'signInPasskey')}
            </ActionButton>
          </>
        )}
      </form>
    </div>
  );
}

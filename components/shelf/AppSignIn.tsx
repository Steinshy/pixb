'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { FormError } from '@/components/ui/FormError';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { ShelfApiError, shelfApi } from './api';

// The button that had focus is gone once the app has been opened.
const focusOnMount = (link: HTMLAnchorElement | null) => link?.focus();

/** Asks before handing a signed-in browser's account to the phone app. */
export function AppSignIn({
  username,
  challenge,
  state,
}: {
  username: string;
  challenge: string;
  state: string;
}) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common'),
    router = useRouter();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0),
    [appLink, setAppLink] = useState('');
  async function approve() {
    setAttempt((value) => value + 1);
    setBusy(true);
    setError('');
    try {
      const { code } = await shelfApi<{ code: string }>('/api/v1/sessions/app/code', {
        method: 'POST',
        body: JSON.stringify({ challenge }),
      });
      const link = `pixb://sign-in?${new URLSearchParams({ code, state })}`;
      setAppLink(link);
      window.location.assign(link);
    } catch (cause) {
      const signedOut = cause instanceof ShelfApiError && cause.status === 401;
      setError(t(signedOut ? 'unauthorized' : 'requestFailed'));
      // The page shows the sign-in form again when the browser's own session has ended.
      if (signedOut) router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-form-panel" key={appLink ? 'done' : 'ask'}>
      <div className="auth-form-heading" role={appLink ? 'status' : undefined}>
        <h1>{t(appLink ? 'appSignInDoneTitle' : 'appSignInTitle')}</h1>
        <p>{appLink ? t('appSignInDoneHint') : t('appSignInHint', { name: username })}</p>
      </div>
      <div className="shelf-form auth-form">
        {error && <FormError message={error} key={attempt} />}
        <div className="dialog-actions">
          {appLink ? (
            <a className="button primary-button" href={appLink} ref={focusOnMount}>
              {t('appSignInOpen')}
            </a>
          ) : (
            <>
              <Link className="button" href="/">
                {tc('cancel')}
              </Link>
              <ActionButton
                primary
                disabled={busy}
                aria-busy={busy || undefined}
                onClick={() => void approve()}
              >
                {busy && <LoadingMark size={20} />}
                {t(busy ? 'working' : 'loginSubmit')}
              </ActionButton>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

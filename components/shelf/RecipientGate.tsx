'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Clock3, LockKeyhole } from 'lucide-react';
import { FormError } from '@/components/ui/FormError';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { PasswordField } from '@/components/ui/PasswordField';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { Brand } from './Brand';
import { ThemeToggle } from './AppearanceControls';
import { SharedFooter } from './SharedFooter';

/** Stands in for a shared file or collection that asks for a password or has expired. */
export function RecipientGate({
  kind,
  state,
  uid,
}: {
  kind: 'file' | 'collection';
  state: 'passwordRequired' | 'expired';
  uid: string;
}) {
  const t = useTranslations('shelf');
  const file = kind === 'file';
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/${file ? 's' : 'c'}/${encodeURIComponent(uid)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (response.status === 429) {
        setError(t('collectionUnlockRateLimited'));
        return;
      }
      if (response.status === 410) {
        router.refresh();
        return;
      }
      if (!response.ok) {
        setError(t('collectionUnlockFailed'));
        return;
      }
      router.refresh();
    } catch {
      setError(t('requestFailed'));
    } finally {
      setBusy(false);
    }
  }

  const expired = state === 'expired';
  return (
    <div className="recipient recipient-collection-gate">
      <header>
        <Brand />
        <ThemeToggle />
      </header>
      <main>
        <section className="recipient-collection-gate-content">
          <span className="recipient-collection-gate-mark" aria-hidden="true">
            {expired ? <Clock3 size={26} /> : <LockKeyhole size={26} />}
          </span>
          <h1>
            {t(
              file
                ? expired
                  ? 'fileExpiredTitle'
                  : 'fileProtectedTitle'
                : expired
                  ? 'collectionExpiredTitle'
                  : 'collectionProtectedTitle',
            )}
          </h1>
          <p>{t(expired ? 'collectionExpiredHint' : 'collectionProtectedHint')}</p>
          {!expired && (
            <form onSubmit={(event) => void unlock(event)}>
              {error && <FormError message={error} />}
              <PasswordField
                id="share-password"
                label={t('collectionSharePassword')}
                autoComplete="current-password"
                value={password}
                disabled={busy}
                onChange={(event) => setPassword(event.target.value)}
              />
              <ActionButton
                primary
                type="submit"
                disabled={busy || !password}
                aria-busy={busy || undefined}
              >
                {busy && <LoadingMark size={18} />}
                {t(file ? 'fileUnlock' : 'collectionUnlock')}
              </ActionButton>
            </form>
          )}
        </section>
      </main>
      <SharedFooter />
    </div>
  );
}

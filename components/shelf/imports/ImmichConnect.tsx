'use client';
import { useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { FormError } from '@/components/ui/FormError';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { PasswordField } from '@/components/ui/PasswordField';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { ImmichCheck, ServerImport } from '@/types/import';
import { shelfApi } from '../api';
import { ImmichSummary } from './ImmichSummary';
import { useImmichError } from './useImmichError';
import { useImportText } from './useImportText';

/** What the key has to allow in Immich, and what each is for. */
const PERMISSIONS = [
  ['asset.read', 'photos'],
  ['asset.download', 'originals'],
  ['album.read', 'albums'],
  ['user.read', 'account'],
] as const;

/** Asks for a key, shows what it gives access to, and starts. The key is kept nowhere else. */
export function ImmichConnect({
  address,
  onStarted,
}: {
  address: string;
  onStarted: (started: ServerImport) => void;
}) {
  const { t } = useImportText();
  const explain = useImmichError();
  const [key, setKey] = useState('');
  const [found, setFound] = useState<ImmichCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(task: (body: string) => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task(JSON.stringify({ source: 'immich', key }));
    } catch (cause) {
      setError(explain(cause));
    } finally {
      setBusy(false);
    }
  }
  const check = (event: FormEvent) => {
    event.preventDefault();
    void send(async (body) =>
      setFound(await shelfApi<ImmichCheck>('/api/v1/imports/check', { method: 'POST', body })),
    );
  };
  const start = () =>
    void send(async (body) => {
      const { import: started } = await shelfApi<{ import: ServerImport }>('/api/v1/imports', {
        method: 'POST',
        body,
      });
      onStarted(started);
    });
  return (
    <div className="import-view settings-section-content" key={found ? 'found' : 'key'}>
      {error && <FormError key={error} message={error} />}
      {found ? (
        <ImmichSummary found={found} busy={busy} onCancel={() => setFound(null)} onStart={start} />
      ) : (
        <form className="shelf-form" onSubmit={check}>
          <ol className="import-steps">
            <li>
              <div className="import-line">
                <h4>{t('immich.create')}</h4>
                <a
                  className="import-help"
                  href={`${address}/user-settings?isOpen=api-keys`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('immich.openKeys')}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
              <p className="settings-hint">{t('immich.allow')}</p>
              <ul className="import-lines import-permissions">
                {PERMISSIONS.map(([name, purpose]) => (
                  <li key={name}>
                    <code>{name}</code> <span>{t(`immich.permission.${purpose}`)}</span>
                  </li>
                ))}
              </ul>
            </li>
            <li>
              <h4>{t('immich.paste')}</h4>
              <p className="settings-hint" id="immich-key-hint">
                {t('immich.forget')}
              </p>
              <PasswordField
                id="immich-key"
                aria-label={t('immich.key')}
                autoComplete="off"
                required
                value={key}
                disabled={busy}
                aria-describedby="immich-key-hint"
                onChange={(event) => setKey(event.target.value)}
              />
            </li>
          </ol>
          <div className="dialog-actions">
            <ActionButton primary type="submit" disabled={busy} aria-busy={busy || undefined}>
              {busy && <LoadingMark size={18} />}
              {t('immich.connect')}
            </ActionButton>
          </div>
        </form>
      )}
    </div>
  );
}

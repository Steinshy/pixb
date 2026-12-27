'use client';
import { useFormatter, useTranslations } from 'next-intl';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { ActionButton, IconButton } from '@/components/ui/ShelfButtons';
import { UploaderHelp } from './UploaderHelp';
import type { Item, KeyAttributes, RemoveItem } from './types';

export function ApiKeysSection({
  keys,
  busy,
  removing,
  onCreate,
  onRemove,
}: {
  keys: Item<KeyAttributes>[];
  busy: boolean;
  removing: string | null;
  onCreate: () => void;
  onRemove: RemoveItem;
}) {
  const t = useTranslations('shelf');
  const format = useFormatter();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <>
      <div className="settings-section-heading">
        <p className="settings-hint">{t('apiIntro')}</p>
        <ActionButton onClick={onCreate}>
          <Plus size={15} />
          {t('createKey')}
        </ActionButton>
      </div>
      <div className="settings-list">
        {!keys.length && (
          <div className="settings-empty">
            <KeyRound size={24} aria-hidden="true" />
            <p>{t('noKeys')}</p>
            <span>{t('keysEmptyHint')}</span>
          </div>
        )}
        {keys.map((key) => (
          <div className="settings-row" key={key.id}>
            <span>
              {key.attributes.name}
              <small>{key.attributes.scopes.map((scope) => t(`scope_${scope}`)).join(' · ')}</small>
              <small>
                {key.attributes.neverExpires
                  ? t('neverExpires')
                  : t('keyExpires', {
                      date: format.dateTime(new Date(key.attributes.expiresAt), {
                        dateStyle: 'medium',
                        timeZone,
                      }),
                    })}
              </small>
            </span>
            <IconButton
              disabled={busy}
              className="danger-button"
              aria-label={t('revokeKey')}
              aria-busy={removing === `/api/v1/api_keys/${key.id}` || undefined}
              onClick={() =>
                void onRemove(`/api/v1/api_keys/${key.id}`, 'keyWarning', key.attributes.name)
              }
            >
              {removing === `/api/v1/api_keys/${key.id}` ? (
                <LoadingMark size={18} />
              ) : (
                <Trash2 size={15} />
              )}
            </IconButton>
          </div>
        ))}
      </div>
      <UploaderHelp />
    </>
  );
}

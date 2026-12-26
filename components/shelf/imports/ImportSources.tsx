'use client';
import { FileArchive, Server } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { useImportText } from './useImportText';

export type Source = 'google' | 'immich';

/** Where photos can come from. An administrator also sees what is still to set up. */
export function ImportSources({
  immichReady,
  onChoose,
}: {
  immichReady: boolean;
  onChoose: (source: Source) => void;
}) {
  const { t } = useImportText();
  const router = useRouter();
  const choose = (source: Source, name: string) => (
    <ActionButton aria-label={t('chooseSource', { source: name })} onClick={() => onChoose(source)}>
      {t('choose')}
    </ActionButton>
  );
  return (
    <>
      <p className="settings-hint">{t('sourcesHint')}</p>
      <ul className="import-lines import-sources">
        <li className="import-line">
          <FileArchive size={24} strokeWidth={1.4} aria-hidden="true" />
          <div>
            <strong>{t('source')}</strong>
            <small>{t('googleHint')}</small>
          </div>
          {choose('google', t('source'))}
        </li>
        <li className="import-line">
          <Server size={24} strokeWidth={1.4} aria-hidden="true" />
          <div>
            <strong>{t('immich.name')}</strong>
            <small>{t(immichReady ? 'immichHint' : 'immich.noAddress')}</small>
          </div>
          {immichReady ? (
            choose('immich', t('immich.name'))
          ) : (
            <ActionButton onClick={() => router.push('/settings?tab=instance')}>
              {t('setAddress')}
            </ActionButton>
          )}
        </li>
      </ul>
    </>
  );
}

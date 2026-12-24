'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { MotionDetails } from '@/components/ui/MotionDetails';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { ImportLines } from './ImportLines';
import type { ImportRun } from './importRun';
import type { ImportProgress } from './types';

export function ImportResult({
  run,
  progress,
  complete,
}: {
  run: ImportRun;
  progress: ImportProgress;
  /** Every file was settled; otherwise the import was stopped. */
  complete: boolean;
}) {
  const t = useTranslations('import');
  const shelf = useTranslations('shelf');
  const router = useRouter();
  const { added, existing, failed, problems } = progress;
  // Only the first problems are kept, with those of albums among them.
  const more = failed - problems.filter(({ reason }) => reason !== 'collectionAddFailed').length;
  return (
    <>
      <ImportLines
        lines={[
          { key: 'added', count: added },
          { key: 'existing', count: existing },
          { key: 'failed', count: failed },
        ]}
      />
      {!complete && <p className="settings-hint">{t('stoppedHint')}</p>}
      {problems.length > 0 && (
        <MotionDetails className="settings-disclosure">
          <summary>
            {t('problems')}
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <ul className="import-lines settings-disclosure-body">
            {problems.map(({ name, reason }, index) => (
              // Two files can share a name and a reason; the list never changes order.
              <li className="import-line" key={`${index}:${name}`}>
                <strong>{name}</strong>
                <small>{shelf(reason)}</small>
              </li>
            ))}
            {more > 0 && <li className="import-line">{t('problemsMore', { count: more })}</li>}
          </ul>
        </MotionDetails>
      )}
      <div className="dialog-actions">
        <ActionButton onClick={run.clear}>{t('more')}</ActionButton>
        {problems.length > 0 && <ActionButton onClick={run.retryFailed}>{t('retry')}</ActionButton>}
        <ActionButton
          primary
          onClick={() => {
            run.clear();
            router.push('/');
          }}
        >
          {t('library')}
        </ActionButton>
      </div>
    </>
  );
}

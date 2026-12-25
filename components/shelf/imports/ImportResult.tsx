'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { ImportLines } from './ImportLines';
import { ImportProblems } from './ImportProblems';
import type { ImportRun } from './importRun';
import { allSettled, type ImportProgress } from './types';

export function ImportResult({ run, progress }: { run: ImportRun; progress: ImportProgress }) {
  const t = useTranslations('import');
  const shelf = useTranslations('shelf');
  const router = useRouter();
  const { added, existing, failed, problems } = progress;
  // Only the first problems are kept, with those of albums among them.
  const more = failed - problems.filter(({ reason }) => reason !== 'collectionAddFailed').length;
  return (
    <>
      {!allSettled(progress) && <p className="import-warning">{t('stoppedHint')}</p>}
      <ImportLines
        lines={[
          { key: 'added', count: added },
          { key: 'existing', count: existing },
          { key: 'failed', count: failed },
        ]}
      />
      <ImportProblems
        problems={problems.map(({ name, reason }) => ({ name, text: shelf(reason) }))}
        more={more}
      />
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

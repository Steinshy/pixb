'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { ServerImport } from '@/types/import';
import { useShelfUploads } from '../ShelfUploads';
import { ImportLines } from './ImportLines';
import { ImportProblems } from './ImportProblems';
import { ImportProgressBar } from './ImportProgressBar';
import { useImportText } from './useImportText';

type Props = {
  current: ServerImport;
  /** Stops it, or puts its result away. */
  end: () => Promise<void>;
};

/** Ends the import once, however often the button is pressed, and says when that failed. */
function useEnd(end: Props['end']) {
  const { notify } = useShelfUploads();
  const t = useTranslations('shelf');
  const [ending, setEnding] = useState(false);
  return {
    ending,
    run: async (then?: () => void) => {
      setEnding(true);
      try {
        await end();
        then?.();
      } catch {
        notify(t('requestFailed'), 'danger');
      } finally {
        setEnding(false);
      }
    },
  };
}

export function ImmichStatus({ current, end }: Props) {
  const { t, counts } = useImportText();
  const { ending, run } = useEnd(end);
  const { phase, waiting } = current;
  const { total, added, existing, failed } = current.counts;
  const share = phase === 'albums' ? 1 : total ? (added + existing + failed) / total : 0;
  return (
    <>
      <MotionPresence present={waiting !== 'turn'}>
        <ImportProgressBar
          share={share}
          label={t('immich.running')}
          text={phase === 'files' ? t('progress', counts(current.counts)) : t(`immich.${phase}`)}
        />
      </MotionPresence>
      <MotionPresence present={!!waiting}>
        <p className="import-warning" role="status">
          {waiting && t(`immich.${waiting}`)}
        </p>
      </MotionPresence>
      <p className="settings-hint">{t('immich.close')}</p>
      <div className="dialog-actions">
        <ActionButton disabled={ending} onClick={() => void run()}>
          {t('stop')}
        </ActionButton>
      </div>
    </>
  );
}

export function ImmichResult({
  current,
  end,
  onAgain,
}: Props & {
  /** Asks for the key again; missing when there is no server to connect to anymore. */
  onAgain?: () => void;
}) {
  const { t, size } = useImportText();
  const router = useRouter();
  const { ending, run } = useEnd(end);
  const { state, error, problems, missingBytes, unsettled } = current;
  const { added, existing, failed } = current.counts;
  const more = failed - problems.filter(({ reason }) => reason !== 'albumIncomplete').length;
  const note =
    error === 'permissionMissing'
      ? t('immich.error.keyChanged')
      : error
        ? t(`immich.error.${error}`, { size: size(missingBytes) })
        : state === 'cancelled'
          ? t('immich.cancelled')
          : unsettled && t('immich.unsettled');
  // Someone whose import isn't finished most likely wants to go on.
  const carryOn = onAgain && state !== 'done';
  return (
    <>
      {note && <p className="import-warning">{note}</p>}
      <ImportLines
        lines={[
          { key: 'added', count: added },
          { key: 'existing', count: existing },
          { key: 'failed', count: failed },
        ]}
      />
      <ImportProblems
        problems={problems.map(({ name, reason }) => ({
          name,
          text: t(`immich.problem.${reason}`),
        }))}
        more={more}
      />
      <div className="dialog-actions">
        <ActionButton disabled={ending} onClick={() => void run()}>
          {t('more')}
        </ActionButton>
        {onAgain && state === 'done' && failed > 0 && (
          <ActionButton disabled={ending} onClick={() => void run(onAgain)}>
            {t('retry')}
          </ActionButton>
        )}
        <ActionButton
          primary={!carryOn}
          disabled={ending}
          onClick={() => void run(() => router.push('/'))}
        >
          {t('library')}
        </ActionButton>
        {carryOn && (
          <ActionButton primary disabled={ending} onClick={() => void run(onAgain)}>
            {t('carryOn')}
          </ActionButton>
        )}
      </div>
    </>
  );
}

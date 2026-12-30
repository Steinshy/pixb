'use client';
import { useRef } from 'react';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { ImportProgressBar } from './ImportProgressBar';
import type { ImportRun } from './importRun';
import type { ImportProgress } from './types';
import { useImportText } from './useImportText';

/** How far a running import is, and why it waits when it does. */
export function ImportStatus({ run, progress }: { run: ImportRun; progress: ImportProgress }) {
  const { t, counts } = useImportText();
  const stop = useRef<HTMLButtonElement>(null);
  const { pause, bytesDone, bytesTotal } = progress;
  const waitsForSpace = pause !== null && pause !== 'offline' && pause !== 'unauthorized';
  return (
    <>
      <ImportProgressBar
        share={bytesTotal ? bytesDone / bytesTotal : 0}
        label={t('running')}
        text={t('progress', counts(progress))}
      />
      <MotionPresence present={!!pause}>
        <p className="import-warning" role="status">
          {pause && t(`pause.${pause}`)}
        </p>
      </MotionPresence>
      <p className="settings-hint">{t('keepOpen')}</p>
      <div className="dialog-actions">
        <ActionButton ref={stop} onClick={run.stop}>
          {t('stop')}
        </ActionButton>
        <MotionPresence
          className="motion-presence-inline"
          present={waitsForSpace}
          getExitFocus={() => stop.current}
        >
          <ActionButton primary onClick={run.resume}>
            {t('carryOn')}
          </ActionButton>
        </MotionPresence>
      </div>
    </>
  );
}

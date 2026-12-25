'use client';
import { useRef } from 'react';
import { useFormatter } from 'next-intl';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { ImportRun } from './importRun';
import type { ImportProgress } from './types';
import { useImportText } from './useImportText';

/** How far a running import is, and why it waits when it does. */
export function ImportStatus({ run, progress }: { run: ImportRun; progress: ImportProgress }) {
  const { t, counts } = useImportText();
  const format = useFormatter();
  const stop = useRef<HTMLButtonElement>(null);
  const { pause, bytesDone, bytesTotal } = progress;
  const share = bytesTotal ? bytesDone / bytesTotal : 0;
  const waitsForSpace = pause !== null && pause !== 'offline' && pause !== 'unauthorized';
  return (
    <>
      <div className="import-progress">
        <progress max={bytesTotal || 1} value={bytesDone} aria-label={t('running')} />
        <strong>{t('progress', counts(progress))}</strong>
        {/* Every tenth is enough to hear. */}
        <span className="sr-only" role="status">
          {format.number(Math.floor(share * 10) / 10, { style: 'percent' })}
        </span>
      </div>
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

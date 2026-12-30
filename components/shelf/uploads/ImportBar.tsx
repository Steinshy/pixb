'use client';
import Link from 'next/link';
import { X } from 'lucide-react';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { IconButton } from '@/components/ui/ShelfButtons';
import type { ImportRun } from '../imports/importRun';
import { allSettled } from '../imports/types';
import { useImportProgress } from '../imports/useImportRun';
import { useImportText } from '../imports/useImportText';

/** An import in one line, on every page but its own. */
export function ImportBar({ run }: { run: ImportRun }) {
  const { t, counts } = useImportText();
  const progress = useImportProgress(run);
  const { state, pause, bytesDone, bytesTotal } = progress;
  const text = {
    idle: '',
    running: t('barRunning', counts(progress)),
    paused: t('barRunning', counts(progress)),
    done: t(allSettled(progress) ? 'barDone' : 'stopped'),
  }[state];
  return (
    <MotionPresence
      present={state !== 'idle' && !progress.followed}
      className="import-bar"
      role="complementary"
      aria-label={t('source')}
    >
      <div className="import-bar-line">
        {/* Signed out, this page would give way to the sign-in page, and the import with it. */}
        <Link href="/settings?tab=import" target={pause === 'unauthorized' ? '_blank' : undefined}>
          <span>{text}</span>
          <MotionPresence present={!!pause}>
            <small role="status">{pause && t(`pause.${pause}`)}</small>
          </MotionPresence>
          <MotionPresence present={state !== 'done'}>
            <progress max={bytesTotal || 1} value={bytesDone} aria-label={t('running')} />
          </MotionPresence>
        </Link>
        <MotionPresence className="motion-presence-inline" present={state === 'done'}>
          <IconButton aria-label={t('dismiss')} onClick={run.clear}>
            <X size={15} />
          </IconButton>
        </MotionPresence>
      </div>
    </MotionPresence>
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import type { TakeoutPlan } from '@/lib/import/takeout/read';
import { ImportResult } from '../imports/ImportResult';
import { ImportStatus } from '../imports/ImportStatus';
import { ImportSummary } from '../imports/ImportSummary';
import { TakeoutPicker } from '../imports/TakeoutPicker';
import { useImportProgress } from '../imports/useImportRun';
import { allSettled } from '../imports/types';
import { useImportText } from '../imports/useImportText';
import { useShelfUploads } from '../ShelfUploads';

/** One import from start to end: pick the files, check what was found, follow it, see the result. */
export function ImportSection() {
  const { t } = useImportText();
  const { importRun } = useShelfUploads();
  const progress = useImportProgress(importRun);
  const [zips, setZips] = useState<File[]>([]);
  const [plan, setPlan] = useState<TakeoutPlan | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { state } = progress;
  const view =
    state === 'idle' ? (plan ? 'ready' : 'source') : state !== 'done' ? 'running' : 'done';
  const lastView = useRef(view);
  useEffect(() => importRun.follow(), [importRun]);
  useEffect(() => {
    // The button that led here is gone: go on from the top of what replaced it. An import that
    // ends by itself leaves the focus wherever else it is.
    if (lastView.current !== view && document.activeElement === document.body)
      heading.current?.focus();
    lastView.current = view;
  }, [view]);
  return (
    <div className="settings-section-content import-view" key={view}>
      <h3 ref={heading} tabIndex={-1}>
        {t(view === 'done' && !allSettled(progress) ? 'stopped' : view)}
      </h3>
      {view === 'source' && <TakeoutPicker zips={zips} onZips={setZips} onPlan={setPlan} />}
      {view === 'ready' && plan && (
        <ImportSummary
          plan={plan}
          onCancel={() => setPlan(null)}
          onStarted={() => {
            setPlan(null);
            setZips([]);
          }}
        />
      )}
      {view === 'running' && <ImportStatus run={importRun} progress={progress} />}
      {view === 'done' && <ImportResult run={importRun} progress={progress} />}
    </div>
  );
}

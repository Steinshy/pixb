'use client';
import { useContext, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import { LoadingState } from '@/components/ui/LoadingState';
import { TextButton } from '@/components/ui/ShelfButtons';
import UserContext from '@/lib/contexts/UserContext';
import type { TakeoutPlan } from '@/lib/import/takeout/read';
import { ImmichConnect } from '../imports/ImmichConnect';
import { ImmichResult, ImmichStatus } from '../imports/ImmichProgress';
import { ImportResult } from '../imports/ImportResult';
import { ImportSources, type Source } from '../imports/ImportSources';
import { ImportStatus } from '../imports/ImportStatus';
import { ImportSummary } from '../imports/ImportSummary';
import { TakeoutPicker } from '../imports/TakeoutPicker';
import { useImportProgress } from '../imports/useImportRun';
import { useServerImport } from '../imports/useServerImport';
import { allSettled } from '../imports/types';
import { useImportText } from '../imports/useImportText';
import { useShelfUploads } from '../ShelfUploads';

/** One import from start to end: pick a source, check what was found, follow it, see the result. */
export function ImportSection() {
  const { t } = useImportText();
  const shelf = useTranslations('shelf');
  const { importRun } = useShelfUploads();
  const progress = useImportProgress(importRun);
  const server = useServerImport();
  const admin = useContext(UserContext).data?.attributes.role === 'admin';
  const [source, setSource] = useState<Source | null>(null);
  const [zips, setZips] = useState<File[]>([]);
  const [plan, setPlan] = useState<TakeoutPlan | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { current, immichUrl } = server;
  // Without Immich there is nothing to choose; an administrator is told how to add it.
  const choice = !server.failed && (!!immichUrl || admin);

  const view = (() => {
    if (progress.state !== 'idle') return progress.state === 'done' ? 'done' : 'running';
    if (server.loading) return 'loading';
    if (current) return current.state === 'running' ? 'immichRunning' : 'immichDone';
    if (choice && !source) return 'sources';
    if (source === 'immich' && immichUrl) return 'immich';
    return plan ? 'ready' : 'source';
  })();
  const title = {
    done: t(allSettled(progress) ? 'done' : 'stopped'),
    running: t('running'),
    loading: '',
    immichRunning: t('immich.running'),
    immichDone: t(current?.state === 'done' ? 'done' : 'stopped'),
    sources: t('sources'),
    immich: t('immich.name'),
    ready: t('ready'),
    source: t('source'),
  }[view];

  const lastView = useRef(view);
  useEffect(() => importRun.follow(), [importRun]);
  useEffect(() => {
    // The button that led here is gone: go on from the top of what replaced it. An import that
    // ends by itself leaves the focus wherever else it is.
    if (
      lastView.current !== view &&
      lastView.current !== 'loading' &&
      document.activeElement === document.body
    )
      heading.current?.focus();
    lastView.current = view;
  }, [view]);

  if (view === 'loading') return <LoadingState />;
  return (
    <div className="settings-section-content import-view" key={view}>
      {choice && (view === 'source' || view === 'immich') && (
        <TextButton className="import-back" onClick={() => setSource(null)}>
          <ChevronLeft size={16} aria-hidden="true" />
          {t('back')}
        </TextButton>
      )}
      <div className="import-heading">
        <h3 ref={heading} tabIndex={-1}>
          {title}
        </h3>
        {view === 'immich' && <small>{new URL(immichUrl).host}</small>}
      </div>
      {server.failed && view === 'source' && (
        <p className="shelf-error" role="alert">
          {shelf('requestFailed')} <TextButton onClick={server.load}>{shelf('retry')}</TextButton>
        </p>
      )}
      {view === 'sources' && <ImportSources immichReady={!!immichUrl} onChoose={setSource} />}
      {view === 'source' && <TakeoutPicker zips={zips} onZips={setZips} onPlan={setPlan} />}
      {view === 'ready' && plan && (
        <ImportSummary
          plan={plan}
          onCancel={() => setPlan(null)}
          onStarted={() => {
            setSource(null);
            setPlan(null);
            setZips([]);
          }}
        />
      )}
      {view === 'running' && <ImportStatus run={importRun} progress={progress} />}
      {view === 'done' && <ImportResult run={importRun} progress={progress} />}
      {view === 'immich' && (
        <ImmichConnect
          address={immichUrl}
          onStarted={(started) => {
            setSource(null);
            server.started(started);
          }}
        />
      )}
      {view === 'immichRunning' && current && <ImmichStatus current={current} end={server.end} />}
      {view === 'immichDone' && current && (
        <ImmichResult
          current={current}
          end={server.end}
          onAgain={immichUrl ? () => setSource('immich') : undefined}
        />
      )}
    </div>
  );
}

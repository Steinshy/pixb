'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, FileArchive } from 'lucide-react';
import type { TakeoutPlan } from '@/lib/import/takeout/read';
import { ZipError } from '@/lib/import/zip';
import { FormError } from '@/components/ui/FormError';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { useShelfUploads } from '../ShelfUploads';
import { INTERNAL_DRAG_TYPE } from '../uploads/useUploadDrop';
import { useImportText } from './useImportText';

const HELP = 'https://support.google.com/accounts/answer/3024190';
const sameFile = (a: File, b: File) =>
  a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** All the ZIP files of one Google Takeout export, read together once they are all there. */
export function TakeoutPicker({
  zips,
  onZips,
  onPlan,
}: {
  zips: File[];
  onZips: (zips: File[]) => void;
  onPlan: (plan: TakeoutPlan) => void;
}) {
  const { t, size } = useImportText();
  const { dragging } = useShelfUploads();
  const input = useRef<HTMLInputElement>(null);
  const zone = useRef<HTMLButtonElement>(null);
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const filled = zips.length > 0;
  const chosen = t('chosen', {
    count: zips.length,
    size: size(zips.reduce((total, zip) => total + zip.size, 0)),
  });
  const add = (files: File[]) => {
    if (reading || !files.length) return;
    setError('');
    onZips([...zips, ...files.filter((file) => !zips.some((zip) => sameFile(zip, file)))]);
  };
  const latestAdd = useRef(add);
  useEffect(() => {
    latestAdd.current = add;
  });
  useEffect(() => {
    // The whole page says "Release to add them": a ZIP dropped beside the zone is meant for it too,
    // and would otherwise be uploaded as a file of the library.
    const drop = (event: DragEvent) => {
      const { types, files } = event.dataTransfer ?? {};
      if (!files?.length || types?.includes(INTERNAL_DRAG_TYPE)) return;
      event.preventDefault();
      latestAdd.current(Array.from(files));
    };
    document.addEventListener('drop', drop, true);
    return () => document.removeEventListener('drop', drop, true);
  }, []);
  async function read() {
    setError('');
    setReading({ done: 0, total: 0 });
    try {
      const { readTakeout } = await import('@/lib/import/takeout/read');
      const plan = await readTakeout(zips, (done, total) => setReading({ done, total }));
      const { items, drive } = plan;
      if (items.length || drive.media.length || drive.other.length) onPlan(plan);
      else setError(t('empty'));
    } catch (cause) {
      if (cause instanceof ZipError) {
        setError(t(cause.code, { name: cause.zip.name }));
        // Out of the way, so a good copy of it can be added.
        if (cause.code !== 'oldBrowser') onZips(zips.filter((zip) => zip !== cause.zip));
      } else {
        setError(t('unreadable'));
        onZips([]);
      }
    } finally {
      setReading(null);
    }
  }
  return (
    <div className="import-view">
      <p className="settings-hint">
        {t('intro')}{' '}
        <a className="import-help" href={HELP} target="_blank" rel="noreferrer">
          {t('how')}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </p>
      <button
        ref={zone}
        type="button"
        className="drop-card import-drop"
        data-filled={filled || undefined}
        disabled={!!reading}
        onClick={() => input.current?.click()}
      >
        <FileArchive size={24} strokeWidth={1.4} aria-hidden="true" />
        <span key={zips.length}>
          <strong>{dragging && !reading ? t('release') : filled ? chosen : t('drop')}</strong>
          <u>{t(filled ? 'addMore' : 'browse')}</u>
          {!filled && <small className="import-computer">{t('computer')}</small>}
        </span>
      </button>
      <input
        hidden
        ref={input}
        type="file"
        multiple
        accept=".zip,application/zip"
        onChange={(event) => {
          add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      {error && <FormError key={error} message={error} />}
      <MotionPresence present={filled} getExitFocus={() => zone.current}>
        <div className="import-view">
          <MotionPresence present={!!reading}>
            <div className="import-progress">
              <span role="status">{t('reading')}</span>
              <progress
                max={reading?.total || 1}
                value={reading?.done ?? 0}
                aria-label={t('reading')}
              />
            </div>
          </MotionPresence>
          <div className="dialog-actions">
            <ActionButton
              disabled={!!reading}
              onClick={() => {
                setError('');
                onZips([]);
              }}
            >
              {t('removeAll')}
            </ActionButton>
            <ActionButton primary disabled={!!reading} onClick={() => void read()}>
              {t('continue')}
            </ActionButton>
          </div>
        </div>
      </MotionPresence>
    </div>
  );
}

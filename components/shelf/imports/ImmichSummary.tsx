'use client';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { ImmichCheck } from '@/types/import';
import { ImportLines } from './ImportLines';
import { useFreeSpace } from './useFreeSpace';
import { useImportText } from './useImportText';

/** What the key gives access to. The files are only counted once the import runs. */
export function ImmichSummary({
  found: { albums, bytesUsed },
  busy,
  onCancel,
  onStart,
}: {
  found: ImmichCheck;
  busy: boolean;
  onCancel: () => void;
  onStart: () => void;
}) {
  const { t, size } = useImportText();
  const free = useFreeSpace();
  return (
    <>
      <ImportLines
        lines={[{ key: 'albums', count: albums, hint: t('albumsHint', { count: albums }) }]}
      />
      {bytesUsed !== null && (
        <p className="settings-hint">
          {free === null
            ? t('immich.size', { size: size(bytesUsed) })
            : t('immich.room', { size: size(bytesUsed), free: size(free) })}
        </p>
      )}
      <MotionPresence present={bytesUsed !== null && free !== null && bytesUsed > free}>
        <p className="import-warning" role="status">
          {t('immich.tight')}
        </p>
      </MotionPresence>
      <p className="settings-hint">{t('immich.later')}</p>
      <div className="dialog-actions">
        <ActionButton disabled={busy} onClick={onCancel}>
          {t('cancel')}
        </ActionButton>
        <ActionButton primary disabled={busy} aria-busy={busy || undefined} onClick={onStart}>
          {busy && <LoadingMark size={18} />}
          {t('start')}
        </ActionButton>
      </div>
    </>
  );
}

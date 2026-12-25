'use client';
import { useContext, useEffect, useState } from 'react';
import type { TakeoutPlan } from '@/lib/import/takeout/read';
import type { ImportItem } from '@/lib/import/types';
import UserContext from '@/lib/contexts/UserContext';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { useShelfUploads } from '../ShelfUploads';
import { findMatches } from '../uploads/useDuplicates';
import { ImportLines } from './ImportLines';
import { useImportText } from './useImportText';

/** Details without a photo happen; more than this and a ZIP file was probably left out. */
const MISSING_WORTH_A_WARNING = 5;
const bytesOf = (items: ImportItem[]) => items.reduce((total, { size }) => total + size, 0);

/** The room it takes at least: a file as large as one in the library is probably that one. */
async function bytesToAdd(items: ImportItem[]): Promise<number> {
  const sized = items.filter(({ size }) => size > 0);
  const matches = await findMatches(sized.map(({ size }) => ({ size })));
  return bytesOf(sized.filter((_, index) => !matches[index]));
}

export function ImportSummary({
  plan,
  onCancel,
  onStarted,
}: {
  plan: TakeoutPlan;
  onCancel: () => void;
  onStarted: () => void;
}) {
  const { t, size } = useImportText();
  const { importRun, quota } = useShelfUploads();
  const userId = useContext(UserContext).data?.id;
  const [needed, setNeeded] = useState(0);
  const { items, albums, withoutDetails, trashed, outside, missing } = plan;
  const bytes = bytesOf(items);
  const free =
    quota && !quota.unlimited && quota.total !== null
      ? Math.max(0, quota.total - quota.used)
      : null;
  const tight = free !== null && bytes > free;
  useEffect(() => {
    if (!tight) return;
    let live = true;
    // Without an answer the import itself says so once there is no room left.
    bytesToAdd(items).then(
      (result) => live && setNeeded(result),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [items, tight]);
  return (
    <>
      <ImportLines
        lines={[
          {
            key: 'photos',
            count: items.length,
            hint: free === null ? size(bytes) : t('room', { size: size(bytes), free: size(free) }),
          },
          {
            key: 'albums',
            count: albums.length,
            hint: t('albumsHint', { count: albums.length }),
          },
          {
            key: 'withoutDetails',
            count: withoutDetails,
            hint: t('withoutDetailsHint', { count: withoutDetails }),
          },
          { key: 'trashed', count: trashed, hint: t('leftOut') },
          { key: 'outside', count: outside, hint: t('leftOut') },
        ]}
      />
      {missing > MISSING_WORTH_A_WARNING && (
        <p className="import-warning" role="status">
          {t('missing')}
        </p>
      )}
      <MotionPresence present={tight && needed > free}>
        <p className="import-warning" role="status">
          {t('noRoom', { size: size(needed), free: size(free ?? 0) })}
        </p>
      </MotionPresence>
      <div className="dialog-actions">
        <ActionButton onClick={onCancel}>{t('cancel')}</ActionButton>
        <ActionButton
          primary
          disabled={!userId}
          onClick={() => {
            if (!userId) return;
            importRun.start(userId, items, albums);
            onStarted();
          }}
        >
          {t('start')}
        </ActionButton>
      </div>
    </>
  );
}

'use client';
import { useContext, useEffect, useState } from 'react';
import type { TakeoutPlan } from '@/lib/import/takeout/read';
import type { ImportItem } from '@/lib/import/types';
import UserContext from '@/lib/contexts/UserContext';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { Switch } from '@/components/ui/Switch';
import { useShelfUploads } from '../ShelfUploads';
import { findMatches } from '../uploads/useDuplicates';
import { ImportLines } from './ImportLines';
import { useDriveChoice } from './useDriveChoice';
import { useFreeSpace } from './useFreeSpace';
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
  const { importRun } = useShelfUploads();
  const userId = useContext(UserContext).data?.id;
  const [needed, setNeeded] = useState<{ items: ImportItem[]; bytes: number } | null>(null);
  const { items: photos, albums, withoutDetails, trashed, drive, outside, missing } = plan;
  const { fixed, choice, items, choose, remember } = useDriveChoice(plan, userId);
  const bytes = bytesOf(items);
  const free = useFreeSpace();
  const tight = free !== null && bytes > free;
  useEffect(() => {
    if (!tight) return;
    let live = true;
    // Without an answer the import itself says so once there is no room left.
    bytesToAdd(items).then(
      (result) => live && setNeeded({ items, bytes: result }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [items, tight]);
  // An answer about another choice says nothing about this one.
  const lacking = tight && needed?.items === items && needed.bytes > free;
  // A photo or video can still have a date inside, which only the server reads.
  const undated = drive.other.filter(({ modified }) => !modified).length;
  const driveLine = (key: 'driveMedia' | 'driveOther', kind: keyof typeof drive) => ({
    key,
    count: drive[kind].length,
    hint: [
      t('chosen', { count: drive[kind].length, size: size(bytesOf(drive[kind])) }),
      kind === 'other' && undated > 0 && t('driveUndated', { count: undated }),
    ]
      .filter(Boolean)
      .join(' · '),
    control: !fixed && (
      <Switch
        aria-label={t(key)}
        isSelected={choice[kind]}
        onValueChange={(selected) => choose({ [kind]: selected })}
      />
    ),
  });
  return (
    <>
      <ImportLines
        lines={[
          {
            key: 'photos',
            count: photos.length,
            hint:
              free === null
                ? size(bytesOf(photos))
                : t('room', { size: size(bytesOf(photos)), free: size(free) }),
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
          driveLine('driveMedia', 'media'),
          driveLine('driveOther', 'other'),
        ]}
      />
      {missing > MISSING_WORTH_A_WARNING && (
        <p className="import-warning" role="status">
          {t('missing')}
        </p>
      )}
      <MotionPresence present={lacking}>
        <p className="import-warning" role="status">
          {t('noRoom', { size: size(needed?.bytes ?? 0), free: size(free ?? 0) })}
        </p>
      </MotionPresence>
      <div className="dialog-actions">
        <ActionButton onClick={onCancel}>{t('cancel')}</ActionButton>
        <ActionButton
          primary
          disabled={!userId || !items.length}
          onClick={() => {
            // The button waits for the person to be known.
            importRun.start(userId!, items, albums, remember(userId!));
            onStarted();
          }}
        >
          {t('start')}
        </ActionButton>
      </div>
    </>
  );
}

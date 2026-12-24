import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { DropdownSelect } from '@/components/ui/DropdownSelect';
import { FormError } from '@/components/ui/FormError';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { Button, Checkbox, Input } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { requestBatches } from '@/lib/utils/batches';
import { dayOf, isFileDay } from '@/lib/utils/days';
import { monthLabel } from '@/lib/utils/months';
import type { LibraryFile } from '@/types/library';
import { shelfApi } from '../api';
import { Dialog } from '../Dialog';
import type { useShelfUploads } from '../ShelfUploads';
import { AffectedFiles } from './AffectedFiles';
import { useErrorText } from './useErrorText';

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));

/** Corrects when files were taken. Only the date PixB sorts by changes, never the original. */
export function ChangeDateDialog({
  files,
  uploads,
  onSaved,
  onClose,
}: {
  /** The files as they were when the dialog opened. */
  files: LibraryFile[];
  uploads: ReturnType<typeof useShelfUploads>;
  onSaved: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errorText = useErrorText();
  const [targets, setTargets] = useState(files);
  const [initialYear, initialMonth, initialDay] = dayOf(files[0].timelineAt).split('-');
  const [day, setDay] = useState(String(Number(initialDay)));
  const [month, setMonth] = useState(initialMonth);
  const [year, setYear] = useState(initialYear);
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const count = files.length;
  const mixed = files.some((file) => dayOf(file.timelineAt) !== dayOf(files[0].timelineAt));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const date = own ? null : `${year.trim()}-${month}-${day.trim().padStart(2, '0')}`;
    if (date && !isFileDay(date)) {
      setError(t('invalidDate'));
      return;
    }
    setBusy(true);
    setError('');
    let left = targets;
    try {
      for (const batch of requestBatches(targets)) {
        await shelfApi('/api/v1/medias', {
          method: 'PATCH',
          body: JSON.stringify({ ids: batch.map((file) => file.id), date }),
        });
        left = left.slice(batch.length);
      }
      uploads.notify(t('dateChanged', { count }));
      onSaved();
    } catch (cause) {
      // Trying again continues with the files that are left.
      setTargets(left);
      setError(errorText(cause));
    } finally {
      if (left.length < targets.length) uploads.refresh();
      setBusy(false);
    }
  }

  return (
    <Dialog mobilePresentation="sheet" canClose={!busy} title={t('changeDate')} onClose={onClose}>
      <form className="shelf-form dialog-layout-body" noValidate onSubmit={save}>
        <div className="dialog-scroll-body">
          {error && <FormError message={error} />}
          {count > 1 && <AffectedFiles files={targets} />}
          <MotionPresence present={!own} animateInitial={false}>
            <div className="file-date-fields">
              <Input
                label={t('dateDay')}
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                isDisabled={busy}
                value={day}
                onValueChange={setDay}
              />
              <DropdownSelect
                label={t('dateMonth')}
                ariaLabel={`${t('dateMonth')}: ${monthLabel(`2000-${month}`, locale, false)}`}
                value={month}
                options={MONTHS.map((value) => ({
                  value,
                  label: monthLabel(`2000-${value}`, locale, false),
                }))}
                isDisabled={busy}
                onValueChange={setMonth}
              />
              <Input
                label={t('dateYear')}
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                isDisabled={busy}
                value={year}
                onValueChange={setYear}
              />
            </div>
            {mixed && <p className="file-date-hint">{t('dateMixedHint')}</p>}
          </MotionPresence>
          <Checkbox
            className="check-row"
            isDisabled={busy}
            isSelected={own}
            onValueChange={(selected) => {
              setOwn(selected);
              setError('');
            }}
          >
            {t('dateOwn', { count })}
          </Checkbox>
        </div>
        <div className="dialog-actions">
          <Button isDisabled={busy} onPress={onClose}>
            {tc('cancel')}
          </Button>
          <ActionButton primary type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && <LoadingMark size={18} />}
            {tc('save')}
          </ActionButton>
        </div>
      </form>
    </Dialog>
  );
}

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { Input } from '@/components/ui/primitives';
import type { ImmichCheck } from './useImmichCheck';

/** Where people import from, and whether Immich answers there. */
export function ImmichAddress({
  value,
  onChange,
  isNew,
  check: { looking, found, problem },
  busy,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Typed but not saved yet. A saved address that works needs no words, only the tick. */
  isNew: boolean;
  check: ImmichCheck;
  busy: boolean;
}) {
  const t = useTranslations('shelf');
  const state = problem ? 'refused' : found ? 'found' : looking ? 'looking' : 'none';
  const news = found ? t('immichFound') : looking ? t('immichLooking') : '';
  const line = problem ?? (isNew ? news : '');
  return (
    <fieldset className="settings-instance-row" disabled={busy}>
      <legend className="sr-only">{t('immichAddress')}</legend>
      <div className="settings-instance-copy">
        <h3 aria-hidden="true">{t('immichAddress')}</h3>
        <p id="instance-immich-hint">{t('immichAddressHint')}</p>
      </div>
      <div className="settings-instance-controls">
        <Input
          className="settings-instance-address-input"
          type="text"
          aria-label={t('immichAddress')}
          aria-describedby={`instance-immich-hint${problem ? ' instance-immich-status' : ''}`}
          isInvalid={!!problem}
          inputMode="url"
          autoComplete="off"
          placeholder={t('immichAddressPlaceholder')}
          maxLength={2000}
          value={value}
          onValueChange={onChange}
          endContent={
            <span className="settings-immich-mark" data-state={state} aria-hidden="true">
              <LoadingMark size={18} />
              <Check size={18} className="settings-immich-tick" />
            </span>
          }
        />
        <div role="status">
          {found && !isNew && <span className="sr-only">{t('immichWorks')}</span>}
          <MotionPresence present={!!line}>
            <p
              key={state}
              id="instance-immich-status"
              className="settings-immich-status"
              data-state={state}
            >
              {line}
            </p>
          </MotionPresence>
        </div>
      </div>
    </fieldset>
  );
}

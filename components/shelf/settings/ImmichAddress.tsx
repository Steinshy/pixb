import { useTranslations } from 'next-intl';
import { CircleCheck } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { Input } from '@/components/ui/primitives';
import type { ImmichCheck } from './useImmichCheck';

/** Where people import from, with the answer of the Immich found there. */
export function ImmichAddress({
  value,
  onChange,
  check: { looking, version, problem },
  busy,
}: {
  value: string;
  onChange: (value: string) => void;
  check: ImmichCheck;
  busy: boolean;
}) {
  const t = useTranslations('shelf');
  const [state, line] = problem
    ? ['refused', problem]
    : version
      ? ['online', t('immichOnline', { version })]
      : looking
        ? ['looking', t('immichLooking')]
        : ['none', ''];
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
              <CircleCheck size={18} className="settings-immich-tick" />
            </span>
          }
        />
        <div role="status">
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

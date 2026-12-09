'use client';

import { useLocale, useTranslations } from 'next-intl';
import { NumberInput } from '@/components/ui/NumberInput';
import { Button } from '@/components/ui/primitives';

export type ExpirationChoice = 'current' | 'never' | 'day' | 'week' | 'month' | 'custom';
export type ExpirationUnit = 'hour' | 'day' | 'week' | 'month';

const PRESET_MILLISECONDS = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
} as const;

export function resolveShareExpiration(
  choice: ExpirationChoice,
  current: Date | null,
  amountValue: string,
  unit: ExpirationUnit,
  now = Date.now(),
): Date | null | undefined {
  if (choice === 'current') return current ?? undefined;
  if (choice === 'never') return null;
  if (choice !== 'custom') return new Date(now + PRESET_MILLISECONDS[choice]);
  const amount = Number(amountValue);
  if (!Number.isInteger(amount) || amount < 1) return undefined;
  if (unit !== 'month') {
    const unitMilliseconds = {
      hour: 60 * 60 * 1000,
      day: 24 * 60 * 60 * 1000,
      week: 7 * 24 * 60 * 60 * 1000,
    }[unit];
    return new Date(now + amount * unitMilliseconds);
  }
  const result = new Date(now);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + amount);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

export function CollectionShareExpirationField({
  customAmount,
  customUnit,
  disabled,
  onCustomAmountChange,
  onCustomUnitChange,
}: {
  customAmount: string;
  customUnit: ExpirationUnit;
  disabled: boolean;
  onCustomAmountChange: (value: string) => void;
  onCustomUnitChange: (unit: ExpirationUnit) => void;
}) {
  const t = useTranslations('shelf');
  const locale = useLocale();
  const format = (date: Date) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  const preview = resolveShareExpiration('custom', null, customAmount, customUnit);
  const units = [
    ['hour', 'collectionShareExpirationHours'],
    ['day', 'collectionShareExpirationDays'],
    ['week', 'collectionShareExpirationWeeks'],
    ['month', 'collectionShareExpirationMonths'],
  ] as const;

  return (
    <fieldset className="collection-share-expiration">
      <legend className="sr-only">{t('collectionShareExpirationCustom')}</legend>
      <div className="collection-share-expiration-custom">
        <div className="collection-share-expiration-custom-controls">
          <NumberInput
            label={t('collectionShareExpirationCustomAmount')}
            min={1}
            step={1}
            value={customAmount}
            isDisabled={disabled}
            onValueChange={onCustomAmountChange}
          />
          <div className="collection-share-expiration-units">
            {units.map(([value, label]) => (
              <Button
                key={value}
                color={customUnit === value ? 'primary' : 'default'}
                aria-pressed={customUnit === value}
                isDisabled={disabled}
                onPress={() => onCustomUnitChange(value)}
              >
                {t(label)}
              </Button>
            ))}
          </div>
        </div>
        {preview && (
          <p className="collection-share-expiration-preview">
            {t('collectionShareExpirationPreview', { date: format(preview) })}
          </p>
        )}
      </div>
    </fieldset>
  );
}

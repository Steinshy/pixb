'use client';

import { Clock3, Download, LockKeyhole } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { PasswordField } from '@/components/ui/PasswordField';
import { DropdownSelect } from '@/components/ui/DropdownSelect';
import { Switch } from '@/components/ui/Switch';
import {
  CollectionShareExpirationField,
  type ExpirationChoice,
  type ExpirationUnit,
} from './CollectionShareExpirationField';
import { CollectionShareSettingRow } from './CollectionShareSettingRow';

type Props = {
  busy: boolean;
  passwordProtected: boolean;
  /** Left out for a single file, which has no such setting. */
  allowDownload?: boolean;
  passwordEnabled: boolean;
  password: string;
  currentExpiration: Date | null;
  expirationChoice: ExpirationChoice;
  customExpirationAmount: string;
  customExpirationUnit: ExpirationUnit;
  onAllowDownloadChange: (selected: boolean) => void;
  onPasswordEnabledChange: (selected: boolean) => void;
  onPasswordChange: (password: string) => void;
  onExpirationChoiceChange: (choice: ExpirationChoice) => void;
  onCustomExpirationAmountChange: (amount: string) => void;
  onCustomExpirationUnitChange: (unit: ExpirationUnit) => void;
};

export function CollectionShareAccessSettings(props: Props) {
  const t = useTranslations('shelf');
  const locale = useLocale();
  const currentExpirationLabel = props.currentExpiration
    ? t('collectionShareExpirationCurrent', {
        date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
          props.currentExpiration,
        ),
      })
    : null;
  const expirationLabel =
    props.expirationChoice === 'current' && currentExpirationLabel
      ? currentExpirationLabel
      : t(
          {
            never: 'collectionShareExpirationNever',
            day: 'collectionShareExpirationDay',
            week: 'collectionShareExpirationWeek',
            month: 'collectionShareExpirationMonth',
            custom: 'collectionShareExpirationCustom',
            current: 'collectionShareExpirationNever',
          }[props.expirationChoice],
        );
  const expirationOptions = [
    ...(currentExpirationLabel
      ? [{ value: 'current' as const, label: currentExpirationLabel }]
      : []),
    { value: 'never' as const, label: t('collectionShareExpirationNever') },
    { value: 'day' as const, label: t('collectionShareExpirationDay') },
    { value: 'week' as const, label: t('collectionShareExpirationWeek') },
    { value: 'month' as const, label: t('collectionShareExpirationMonth') },
    { value: 'custom' as const, label: t('collectionShareExpirationCustom') },
  ];

  return (
    <section className="collection-share-settings-section">
      <h3>{t('collectionShareAccess')}</h3>
      <div className="collection-share-settings-list">
        {props.allowDownload !== undefined && (
          <CollectionShareSettingRow
            icon={Download}
            label={t('collectionShareAllowDownloads')}
            description={t('collectionShareAllowDownloadsHint')}
            control={
              <Switch
                aria-label={t('collectionShareAllowDownloads')}
                isSelected={props.allowDownload}
                isDisabled={props.busy}
                onValueChange={props.onAllowDownloadChange}
              />
            }
          />
        )}
        <CollectionShareSettingRow
          icon={LockKeyhole}
          label={t('collectionSharePasswordProtection')}
          description={t('collectionSharePasswordProtectionHint')}
          control={
            <Switch
              aria-label={t('collectionSharePasswordProtection')}
              isSelected={props.passwordEnabled}
              isDisabled={props.busy}
              onValueChange={props.onPasswordEnabledChange}
            />
          }
        >
          <MotionPresence present={props.passwordEnabled}>
            <PasswordField
              id="collection-share-password"
              label={t(
                props.passwordProtected ? 'collectionShareNewPassword' : 'collectionSharePassword',
              )}
              autoComplete="new-password"
              maxLength={128}
              placeholder={t('collectionSharePasswordPlaceholder')}
              value={props.password}
              disabled={props.busy}
              onChange={(event) => props.onPasswordChange(event.target.value)}
            />
          </MotionPresence>
        </CollectionShareSettingRow>
        <CollectionShareSettingRow
          icon={Clock3}
          label={t('collectionShareExpirationLabel')}
          description={t('collectionShareExpirationHint')}
          control={
            <DropdownSelect
              value={props.expirationChoice}
              options={expirationOptions}
              ariaLabel={t('collectionShareExpirationValue', { value: expirationLabel })}
              isDisabled={props.busy}
              onValueChange={props.onExpirationChoiceChange}
            />
          }
        >
          <MotionPresence present={props.expirationChoice === 'custom'}>
            <CollectionShareExpirationField
              customAmount={props.customExpirationAmount}
              customUnit={props.customExpirationUnit}
              disabled={props.busy}
              onCustomAmountChange={props.onCustomExpirationAmountChange}
              onCustomUnitChange={props.onCustomExpirationUnitChange}
            />
          </MotionPresence>
        </CollectionShareSettingRow>
      </div>
    </section>
  );
}

'use client';

import { useTranslations } from 'next-intl';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AccountThemeOptions } from './AppearanceControls';
import { AccountLanguageOptions } from './LanguageControls';
export function AccountPreferences() {
  const t = useTranslations('shelf');
  return (
    <DropdownMenu.Group className="account-preferences" aria-label={t('preferences')}>
      <AccountThemeOptions />
      <AccountLanguageOptions />
    </DropdownMenu.Group>
  );
}

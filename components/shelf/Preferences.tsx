'use client';

import { useTranslations } from 'next-intl';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AccountThemeOptions, LocaleToggle } from './AppearanceControls';
export { ThemeToggle, LocaleToggle } from './AppearanceControls';
export function AccountPreferences() {
  const t = useTranslations('shelf');
  return (
    <DropdownMenu.Group className="account-preferences" aria-label={t('preferences')}>
      <AccountThemeOptions />
      <DropdownMenu.Item asChild onSelect={(event) => event.preventDefault()}>
        <LocaleToggle labelled />
      </DropdownMenu.Item>
    </DropdownMenu.Group>
  );
}

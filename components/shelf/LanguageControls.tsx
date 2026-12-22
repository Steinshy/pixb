'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { MenuContent } from '@/components/ui/MenuContent';
import { localeNames, locales, type Locale } from '@/i18n/config';
import { AccountPreference } from './AccountPreference';

function LanguageOptions() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('shelf');
  const choose = (next: string) => {
    if (next === locale) return;
    document.cookie = `NEXT_LOCALE=${next};path=/;max-age=31536000;SameSite=Lax`;
    void fetch('/api/v1/user/update_locale', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: next }),
    }).catch(() => {});
    router.refresh();
  };
  return (
    <DropdownMenu.RadioGroup value={locale} aria-label={t('languageName')} onValueChange={choose}>
      {locales.map((option) => (
        // Every language goes by its own name, so people find theirs whatever PixB is showing.
        <DropdownMenu.RadioItem
          key={option}
          value={option}
          lang={option}
          className="library-sort-option"
        >
          <span className="menu-option-text">{localeNames[option]}</span>
          <DropdownMenu.ItemIndicator>
            <Check size={15} aria-hidden="true" />
          </DropdownMenu.ItemIndicator>
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );
}

export function LanguageMenu() {
  const t = useTranslations('shelf');
  const name = localeNames[useLocale() as Locale];
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="locale" aria-label={`${t('languageName')}: ${name}`}>
          {name}
          <ChevronDown className="library-sort-chevron" size={13} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <MenuContent
          className="library-sort-menu language-menu staggered-menu"
          align="end"
          sideOffset={10}
          collisionPadding={12}
        >
          <LanguageOptions />
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AccountLanguageOptions() {
  const t = useTranslations('shelf');
  return (
    <AccountPreference
      icon={Languages}
      label={t('languageName')}
      value={localeNames[useLocale() as Locale]}
    >
      <LanguageOptions />
    </AccountPreference>
  );
}

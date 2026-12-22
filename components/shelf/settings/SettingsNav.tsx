'use client';
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { ACCOUNT_SECTIONS, type Section } from './types';

export function SettingsNav({
  sections,
  section,
  onChange,
}: {
  sections: readonly Section[];
  section: Section;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('shelf');
  const administration = useId();
  // Your own settings first; the ones that change PixB for everyone stand apart.
  const own = sections.filter((value) => ACCOUNT_SECTIONS.includes(value));
  const shared = sections.filter((value) => !ACCOUNT_SECTIONS.includes(value));
  const option = (value: Section) => (
    <DropdownMenu.RadioItem className="library-sort-option" key={value} value={value}>
      <span>{t(`${value}Settings`)}</span>
      <DropdownMenu.ItemIndicator>
        <Check size={16} aria-hidden="true" />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );
  const tab = (value: Section) => (
    <button key={value} aria-current={section === value} onClick={() => onChange(value)}>
      {t(`${value}Settings`)}
    </button>
  );
  return (
    <>
      <div className="settings-mobile-nav">
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="settings-section-trigger"
              aria-label={t('settingsSection')}
            >
              <span>{t(`${section}Settings`)}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <MenuContent
              className="library-sort-menu settings-section-menu"
              align="start"
              sideOffset={6}
              collisionPadding={12}
            >
              <DropdownMenu.RadioGroup
                value={section}
                aria-label={t('settingsSection')}
                onValueChange={onChange}
              >
                {own.map(option)}
                {shared.length > 0 && (
                  <DropdownMenu.Group className="settings-administration">
                    <DropdownMenu.Label>{t('administration')}</DropdownMenu.Label>
                    {shared.map(option)}
                  </DropdownMenu.Group>
                )}
              </DropdownMenu.RadioGroup>
            </MenuContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <nav className="settings-nav" aria-label={t('settings')}>
        {own.map(tab)}
        {shared.length > 0 && (
          <div className="settings-administration" role="group" aria-labelledby={administration}>
            <span id={administration}>{t('administration')}</span>
            {shared.map(tab)}
          </div>
        )}
      </nav>
    </>
  );
}

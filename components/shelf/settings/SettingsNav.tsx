'use client';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import type { Section } from './types';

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
                {sections.map((value) => (
                  <DropdownMenu.RadioItem className="library-sort-option" key={value} value={value}>
                    <span>{t(`${value}Settings`)}</span>
                    <DropdownMenu.ItemIndicator>
                      <Check size={16} aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </MenuContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <nav className="settings-nav" aria-label={t('settings')}>
        {sections.map((s) => (
          <button key={s} aria-current={section === s} onClick={() => onChange(s)}>
            {t(`${s}Settings`)}
          </button>
        ))}
      </nav>
    </>
  );
}

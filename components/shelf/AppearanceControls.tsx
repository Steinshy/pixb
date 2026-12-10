'use client';

import { useState, type ComponentPropsWithRef } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { Check, ChevronDown, Languages, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/contexts/ThemeContext';
import { themeModes } from '@/lib/utils/theme';
import { IconButton } from '@/components/ui/ShelfButtons';

type ToggleProps = ComponentPropsWithRef<'button'> & { labelled?: boolean };

const themeOptions = {
  light: { label: 'lightMode', icon: Sun },
  dark: { label: 'darkMode', icon: Moon },
  system: { label: 'systemMode', icon: Monitor },
} as const;

function ThemeOptions() {
  const { themeMode, setTheme } = useTheme();
  const t = useTranslations('shelf');
  return (
    <DropdownMenu.RadioGroup value={themeMode} onValueChange={setTheme}>
      {themeModes.map((mode) => {
        const { label, icon: Icon } = themeOptions[mode];
        return (
          <DropdownMenu.RadioItem key={mode} value={mode} className="library-sort-option">
            <span className="menu-option-label">
              <Icon size={15} aria-hidden="true" />
              <span className="menu-option-text">{t(label)}</span>
            </span>
            <DropdownMenu.ItemIndicator>
              <Check size={15} aria-hidden="true" />
            </DropdownMenu.ItemIndicator>
          </DropdownMenu.RadioItem>
        );
      })}
    </DropdownMenu.RadioGroup>
  );
}

export function ThemeToggle() {
  const { themeMode } = useTheme();
  const t = useTranslations('shelf');
  const { icon: Icon } = themeOptions[themeMode];
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <IconButton className="theme-toggle" title={t('appearance')} aria-label={t('appearance')}>
          <span className="theme-toggle-face" aria-hidden="true">
            <Icon size={17} />
          </span>
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <MenuContent
          className="library-sort-menu staggered-menu"
          align="end"
          sideOffset={10}
          collisionPadding={12}
        >
          <ThemeOptions />
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AccountThemeOptions() {
  const { themeMode } = useTheme();
  const t = useTranslations('shelf');
  const [expanded, setExpanded] = useState(false);
  const { label, icon: Icon } = themeOptions[themeMode];
  return (
    <>
      <DropdownMenu.Item
        asChild
        onSelect={(event) => {
          event.preventDefault();
          setExpanded((open) => !open);
        }}
      >
        <button
          type="button"
          className="library-sort-option account-preference"
          aria-label={t('appearance')}
          aria-expanded={expanded}
        >
          <Icon size={15} aria-hidden="true" />
          <span className="menu-option-text">{t('appearance')}</span>
          <span className="account-preference-value menu-option-text">{t(label)}</span>
          <ChevronDown className="account-theme-chevron" size={14} aria-hidden="true" />
        </button>
      </DropdownMenu.Item>
      {expanded && (
        <div className="account-theme-options">
          <ThemeOptions />
        </div>
      )}
    </>
  );
}

export function LocaleToggle({ labelled = false, ...props }: ToggleProps) {
  const locale = useLocale(),
    router = useRouter();
  const t = useTranslations('shelf');
  return (
    <button
      {...props}
      type="button"
      className={labelled ? 'library-sort-option account-preference' : 'locale'}
      aria-label={t('language')}
      onClick={(event) => {
        props.onClick?.(event);
        if (event.defaultPrevented) return;
        const next = locale === 'en' ? 'fr' : 'en';
        document.cookie = `NEXT_LOCALE=${next};path=/;max-age=31536000;SameSite=Lax`;
        void fetch('/api/v1/user/update_locale', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale: next }),
        }).catch(() => {});
        router.refresh();
      }}
    >
      {labelled ? (
        <>
          <Languages size={15} aria-hidden="true" />
          <span className="menu-option-text">{t('languageName')}</span>
          <span className="account-preference-value menu-option-text">
            {t(locale === 'en' ? 'english' : 'french')}
          </span>
        </>
      ) : (
        locale.toUpperCase()
      )}
    </button>
  );
}

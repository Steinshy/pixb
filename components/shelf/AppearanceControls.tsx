'use client';

import { useTranslations } from 'next-intl';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/contexts/ThemeContext';
import { themeModes } from '@/lib/utils/theme';
import { IconButton } from '@/components/ui/ShelfButtons';
import { AccountPreference } from './AccountPreference';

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
  const { label, icon } = themeOptions[themeMode];
  return (
    <AccountPreference icon={icon} label={t('appearance')} value={t(label)}>
      <ThemeOptions />
    </AccountPreference>
  );
}

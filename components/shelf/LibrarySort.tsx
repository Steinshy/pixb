'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { CalendarArrowDown, CalendarArrowUp, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { LibraryMenuTrigger } from './library/LibraryMenuTrigger';

const sortIcons = { newest: CalendarArrowDown, oldest: CalendarArrowUp } as const;

export function LibrarySort({
  value,
  onChange,
  scope = 'files',
}: {
  value: 'newest' | 'oldest';
  onChange: (value: 'newest' | 'oldest') => void;
  scope?: 'files' | 'collections';
}) {
  const t = useTranslations('shelf');
  const label = (order: 'newest' | 'oldest') => t(order === 'newest' ? 'latest' : 'oldest');
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <LibraryMenuTrigger
          icon={sortIcons[value]}
          label={label(value)}
          aria-label={t(scope === 'collections' ? 'sortCollectionsWithValue' : 'sortWithValue', {
            value: label(value),
          })}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <MenuContent
          className="library-sort-menu staggered-menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
        >
          <DropdownMenu.RadioGroup
            value={value}
            aria-label={t(scope === 'collections' ? 'sortCollections' : 'sort')}
            // The radio items below only carry the two sort orders.
            onValueChange={(order) => onChange(order as 'newest' | 'oldest')}
          >
            {(['newest', 'oldest'] as const).map((order) => {
              const Icon = sortIcons[order];
              return (
                <DropdownMenu.RadioItem className="library-sort-option" key={order} value={order}>
                  <span className="menu-option-label">
                    <Icon size={15} aria-hidden="true" />
                    <span className="menu-option-text">{label(order)}</span>
                  </span>
                  <DropdownMenu.ItemIndicator>
                    <Check size={15} aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

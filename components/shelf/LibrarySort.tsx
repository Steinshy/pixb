'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import {
  CalendarArrowDown,
  CalendarArrowUp,
  Check,
  ClockArrowDown,
  LayoutGrid,
  Undo2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { LibraryOrder } from '@/types/library';
import { LibraryMenuTrigger } from './library/LibraryMenuTrigger';

const choices = {
  newest: { icon: CalendarArrowDown, label: 'latest' },
  oldest: { icon: CalendarArrowUp, label: 'oldest' },
  added: { icon: ClockArrowDown, label: 'recentlyAdded' },
  custom: { icon: LayoutGrid, label: 'myOrder' },
} as const;
export const DATE_ORDERS = ['newest', 'oldest'] as const;
export const LIBRARY_ORDERS = [...DATE_ORDERS, 'added'] as const;
export const COLLECTION_ORDERS = ['custom', ...DATE_ORDERS] as const;

export function LibrarySort<Order extends LibraryOrder>({
  orders,
  value,
  onChange,
  onReset,
  scope = 'files',
}: {
  orders: readonly Order[];
  value: Order;
  onChange: (value: Order) => void;
  /** Only for an arranged collection: forgets its order. */
  onReset?: () => void;
  scope?: 'files' | 'collections';
}) {
  const t = useTranslations('shelf');
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <LibraryMenuTrigger
          icon={choices[value].icon}
          label={t(choices[value].label)}
          aria-label={t(scope === 'collections' ? 'sortCollectionsWithValue' : 'sortWithValue', {
            value: t(choices[value].label),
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
            // The radio items below only carry the given orders.
            onValueChange={(order) => onChange(order as Order)}
          >
            {orders.map((order) => {
              const { icon: Icon, label } = choices[order];
              return (
                <DropdownMenu.RadioItem className="library-sort-option" key={order} value={order}>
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
          {onReset && (
            <DropdownMenu.Item className="library-sort-option" onSelect={onReset}>
              <span className="menu-option-label">
                <Undo2 size={15} aria-hidden="true" />
                <span className="menu-option-text">{t('resetOrder')}</span>
              </span>
            </DropdownMenu.Item>
          )}
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { CalendarArrowDown, CalendarArrowUp, Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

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
  const [pickedWithPointer, setPickedWithPointer] = useState(false);
  const face = useRef<HTMLSpanElement>(null);
  const label = (order: 'newest' | 'oldest') => t(order === 'newest' ? 'latest' : 'oldest');
  const SelectedIcon = sortIcons[value];
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="library-sort-trigger"
          data-pointer-selection={pickedWithPointer || undefined}
          aria-label={t(scope === 'collections' ? 'sortCollectionsWithValue' : 'sortWithValue', {
            value: label(value),
          })}
          onBlur={() => setPickedWithPointer(false)}
          onKeyDown={() => setPickedWithPointer(false)}
          onPointerDown={(event) => {
            if (
              event.button !== 0 ||
              window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            )
              return;
            face.current?.animate?.(
              [
                { transform: 'translateY(0)', easing: 'ease-out' },
                { transform: 'translateY(1px)', offset: 0.3, easing: 'ease-out' },
                { transform: 'translateY(0)' },
              ],
              { duration: 180 },
            );
          }}
        >
          <span className="library-sort-face" ref={face}>
            <SelectedIcon size={15} aria-hidden="true" />
            <span>{label(value)}</span>
            <ChevronDown className="library-sort-chevron" size={14} aria-hidden="true" />
          </span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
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
                <DropdownMenu.RadioItem
                  className="library-sort-option"
                  key={order}
                  value={order}
                  onClick={(event) => setPickedWithPointer(event.detail > 0)}
                >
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
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

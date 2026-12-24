'use client';

import { useId } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from './primitives';

export function DropdownSelect<T extends string>({
  value,
  options,
  label,
  ariaLabel,
  isDisabled,
  onValueChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  /** Shown above it, which makes it look like the text fields around it. */
  label?: string;
  ariaLabel: string;
  isDisabled?: boolean;
  onValueChange: (value: T) => void;
}) {
  const id = useId();
  const selected = options.find((option) => option.value === value) ?? options[0];
  const menu = (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        {label ? (
          <button
            id={id}
            type="button"
            aria-label={ariaLabel}
            className="settings-role-trigger pixb-field-control"
            disabled={isDisabled}
          >
            <span>{selected?.label}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        ) : (
          <Button
            aria-label={ariaLabel}
            className="pixb-select-trigger"
            endContent={<ChevronDown size={16} aria-hidden="true" />}
            isDisabled={isDisabled}
          >
            {selected?.label}
          </Button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <MenuContent
          className="library-sort-menu staggered-menu pixb-select-menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <DropdownMenu.RadioGroup
            value={value}
            aria-label={ariaLabel}
            onValueChange={(next) => onValueChange(next as T)}
          >
            {options.map((option) => (
              <DropdownMenu.RadioItem
                className="library-sort-option"
                key={option.value}
                value={option.value}
              >
                <span className="menu-option-text">{option.label}</span>
                <DropdownMenu.ItemIndicator>
                  <Check size={15} aria-hidden="true" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
  if (!label) return menu;
  return (
    <div className="pixb-select-field">
      <label htmlFor={id}>{label}</label>
      {menu}
    </div>
  );
}

'use client';

import { useState, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, type LucideIcon } from 'lucide-react';

/** A row of the account menu that shows its current value and opens its choices underneath. */
export function AccountPreference({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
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
          aria-label={label}
          aria-expanded={expanded}
        >
          <Icon size={15} aria-hidden="true" />
          <span className="menu-option-text">{label}</span>
          <span className="account-preference-value menu-option-text">{value}</span>
          <ChevronDown className="account-preference-chevron" size={14} aria-hidden="true" />
        </button>
      </DropdownMenu.Item>
      {expanded && <div className="account-preference-options">{children}</div>}
    </>
  );
}

'use client';

import type { ButtonHTMLAttributes } from 'react';
import clsx from 'clsx';

export function Switch({
  isSelected,
  onValueChange,
  isDisabled,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled' | 'onChange' | 'role'> & {
  isSelected: boolean;
  onValueChange: (selected: boolean) => void;
  isDisabled?: boolean;
}) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={isSelected}
      disabled={isDisabled}
      className={clsx('pixb-switch', className)}
      onClick={(event) => {
        props.onClick?.(event);
        if (!event.defaultPrevented) onValueChange(!isSelected);
      }}
    >
      <span className="pixb-switch-thumb" />
    </button>
  );
}

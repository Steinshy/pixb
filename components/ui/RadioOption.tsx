import type { ComponentProps, ReactNode } from 'react';

// A labelled radio whose visible mark and motion live in the settings styles (.settings-instance-*).
export function RadioOption({
  children,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'className'> & { children: ReactNode }) {
  return (
    <label className="settings-instance-option">
      <input className="sr-only" type="radio" {...props} />
      <span className="settings-instance-radio-mark" aria-hidden="true">
        <span />
      </span>
      {children}
    </label>
  );
}

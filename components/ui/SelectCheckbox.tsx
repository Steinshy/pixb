import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';

// The gallery's file-select box: its look and motion live in styles/interactions.css (.select-file).
export function SelectCheckbox(props: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <label className="select-file">
      <input type="checkbox" {...props} />
      <Check size={12} />
    </label>
  );
}

'use client';

import { forwardRef, useRef } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Input, type InputProps } from './primitives';
import { IconButton } from './ShelfButtons';

export type NumberInputProps = Omit<InputProps, 'type'>;

function finite(value: string | number | undefined) {
  if (value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  ({ min, max, step = 1, isDisabled, isReadOnly, onValueChange, endContent, ...props }, ref) => {
    const t = useTranslations('common');
    const input = useRef<HTMLInputElement>(null);
    const update = (direction: -1 | 1) => {
      const current = finite(input.current?.value);
      const lower = finite(min);
      const upper = finite(max);
      const amount = finite(step) ?? 1;
      const fallback = direction > 0 ? (lower ?? 0) - amount : (upper ?? 0) + amount;
      const next = Math.min(
        upper ?? Infinity,
        Math.max(lower ?? -Infinity, (current ?? fallback) + direction * amount),
      );
      const value = String(Number(next.toFixed(10)));
      if (input.current) input.current.value = value;
      onValueChange?.(value);
    };
    const setRef = (node: HTMLInputElement | null) => {
      input.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };
    return (
      <Input
        {...props}
        ref={setRef}
        type="number"
        min={min}
        max={max}
        step={step}
        isDisabled={isDisabled}
        isReadOnly={isReadOnly}
        onValueChange={onValueChange}
        endContent={
          <div className="pixb-number-actions">
            <IconButton
              className="pixb-number-step"
              aria-label={t('decrease')}
              disabled={isDisabled || isReadOnly}
              onClick={() => update(-1)}
            >
              <Minus size={13} aria-hidden="true" />
            </IconButton>
            <IconButton
              className="pixb-number-step"
              aria-label={t('increase')}
              disabled={isDisabled || isReadOnly}
              onClick={() => update(1)}
            >
              <Plus size={13} aria-hidden="true" />
            </IconButton>
            {endContent}
          </div>
        }
      />
    );
  },
);
NumberInput.displayName = 'NumberInput';

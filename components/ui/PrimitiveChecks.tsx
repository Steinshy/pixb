'use client';

import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import * as SliderPrimitive from '@radix-ui/react-slider';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import React, { forwardRef, ReactNode } from 'react';
import { type Color, type Size } from './primitiveStyles';

export const Checkbox = forwardRef<
  HTMLButtonElement,
  {
    isSelected?: boolean;
    defaultSelected?: boolean;
    onValueChange?: (selected: boolean) => void;
    isDisabled?: boolean;
    isIndeterminate?: boolean;
    color?: Color;
    size?: Size;
    onChange?: () => void;
    className?: string;
    classNames?: Record<string, string>;
    children?: ReactNode;
    'aria-describedby'?: string;
  }
>(
  (
    {
      isSelected,
      defaultSelected,
      onValueChange,
      isDisabled,
      className,
      classNames,
      children,
      ...props
    },
    ref,
  ) => (
    <label
      className={clsx(
        'inline-flex items-center gap-2 text-sm text-foreground',
        isDisabled && 'opacity-50',
        className,
      )}
    >
      <CheckboxPrimitive.Root
        ref={ref}
        aria-describedby={props['aria-describedby']}
        checked={isSelected}
        defaultChecked={defaultSelected}
        onCheckedChange={(checked) => onValueChange?.(checked === true)}
        onClick={() => {
          const onChange = (props as { onChange?: () => void }).onChange;
          onChange?.();
        }}
        disabled={isDisabled}
        className={clsx(
          'pixb-checkbox flex h-4 w-4 items-center justify-center rounded border border-divider bg-content3 text-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
          classNames?.wrapper,
        )}
      >
        <CheckboxPrimitive.Indicator className="pixb-checkbox-indicator">
          <Check size={12} strokeWidth={3} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      {children}
    </label>
  ),
);
Checkbox.displayName = 'Checkbox';

type SliderProps = {
  value?: number | number[];
  defaultValue?: number | number[];
  onChange?: (value: number | number[]) => void;
  onChangeEnd?: () => void;
  min?: number;
  max?: number;
  minValue?: number;
  maxValue?: number;
  step?: number;
  isDisabled?: boolean;
  className?: string;
  classNames?: Record<string, string>;
  label?: ReactNode;
  startContent?: ReactNode;
  endContent?: ReactNode;
  getValue?: (value: number | number[]) => ReactNode;
  id?: string;
};

const Slider = ({
  value,
  defaultValue,
  onChange,
  onChangeEnd,
  min,
  max,
  minValue,
  maxValue,
  step = 1,
  isDisabled,
  className,
  classNames,
  label,
  startContent,
  endContent,
  getValue,
  id,
}: SliderProps) => {
  const normalizedValue = typeof value === 'number' ? [value] : value;
  const normalizedDefault = typeof defaultValue === 'number' ? [defaultValue] : defaultValue;
  const resolvedMin = min ?? minValue ?? 0;
  const resolvedMax = max ?? maxValue ?? 100;
  return (
    <div className={clsx('flex w-full flex-col gap-2', className)}>
      {(label || getValue) && (
        <div className="flex items-center justify-between gap-3 text-sm text-foreground">
          <label htmlFor={id}>{label}</label>
          {getValue && (
            <span className="text-sm text-foreground/60">{getValue(value ?? resolvedMin)}</span>
          )}
        </div>
      )}
      <div className="flex items-center gap-3">
        {startContent}
        <SliderPrimitive.Root
          id={id}
          value={normalizedValue}
          defaultValue={normalizedDefault}
          min={resolvedMin}
          max={resolvedMax}
          step={step}
          disabled={isDisabled}
          onValueChange={(next) => onChange?.(next.length === 1 ? next[0] : next)}
          onValueCommit={onChangeEnd}
          className={clsx(
            'relative flex h-5 w-full touch-none select-none items-center',
            classNames?.base,
          )}
        >
          <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-content3">
            <SliderPrimitive.Range className="absolute h-full bg-primary" />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb className="pixb-slider-thumb block h-4 w-4 rounded-full border border-primary bg-content1" />
        </SliderPrimitive.Root>
        {endContent}
      </div>
    </div>
  );
};
export { Slider };

'use client';

import clsx from 'clsx';
import React, { forwardRef, ReactNode, useId } from 'react';
import { type Color, type Size, type Variant } from './primitiveStyles';

export interface TextInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'size' | 'color' | 'disabled'
> {
  label?: ReactNode;
  labelAction?: ReactNode;
  labelPlacement?: string;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isInvalid?: boolean;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  isClearable?: boolean;
  isRequired?: boolean;
  isMultiline?: boolean;
  onClear?: () => void;
  onValueChange?: (value: string) => void;
  startContent?: ReactNode;
  endContent?: ReactNode;
  classNames?: Record<string, string>;
  color?: Color;
  size?: Size;
  variant?: Variant;
  radius?: string;
}

export type InputProps = TextInputProps;

export const Input = forwardRef<HTMLInputElement, TextInputProps>(
  (
    {
      label,
      labelAction,
      description,
      errorMessage,
      isInvalid,
      isDisabled,
      isReadOnly,
      startContent,
      endContent,
      className,
      classNames,
      id,
      color,
      labelPlacement: _labelPlacement,
      isClearable: _isClearable,
      onClear: _onClear,
      size: _size,
      variant: _variant,
      radius: _radius,
      isRequired,
      onValueChange,
      onChange,
      ...props
    },
    ref,
  ) => {
    const autoId = useId();
    const inputId = id ?? autoId;
    return (
      <div
        className={clsx('group flex w-full flex-col gap-1.5', className)}
        data-invalid={isInvalid || color === 'danger' ? 'true' : undefined}
      >
        {label && (
          <div className="pixb-field-label-row">
            <label
              htmlFor={inputId}
              className={clsx('text-sm font-medium text-foreground', classNames?.label)}
            >
              {label}
            </label>
            {labelAction}
          </div>
        )}
        <div
          className={clsx(
            'pixb-field-control pixb-input-wrapper flex min-h-9 w-full items-center gap-2 rounded-md border border-divider px-3 py-2 transition-colors',
            (isInvalid || color === 'danger') && 'border-danger/60 bg-danger/10',
            classNames?.inputWrapper,
          )}
        >
          {startContent}
          <input
            ref={ref}
            id={inputId}
            disabled={isDisabled}
            readOnly={isReadOnly}
            required={isRequired}
            className={clsx(
              'min-w-0 w-full flex-1 bg-transparent text-base text-foreground placeholder:text-foreground/60 disabled:opacity-50',
              classNames?.input,
            )}
            onChange={(event) => {
              onChange?.(event);
              onValueChange?.(event.currentTarget.value);
            }}
            {...props}
            aria-invalid={
              props['aria-invalid'] ??
              (!!isInvalid || !!errorMessage || color === 'danger' || undefined)
            }
            aria-describedby={
              [props['aria-describedby'], errorMessage || description ? `${inputId}-help` : '']
                .filter(Boolean)
                .join(' ') || undefined
            }
          />
          {endContent}
        </div>
        {(errorMessage || description) && (
          <div
            id={`${inputId}-help`}
            className={clsx(
              'text-sm',
              errorMessage && 'form-field-error',
              errorMessage || isInvalid ? 'text-danger' : 'text-foreground/60',
              classNames?.helperWrapper,
            )}
          >
            {errorMessage || description}
          </div>
        )}
      </div>
    );
  },
);
Input.displayName = 'Input';

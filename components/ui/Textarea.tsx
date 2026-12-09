'use client';

import { forwardRef, useId, type ReactNode, type TextareaHTMLAttributes } from 'react';
import clsx from 'clsx';

export interface TextareaProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'color' | 'disabled'
> {
  label?: ReactNode;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isInvalid?: boolean;
  isDisabled?: boolean;
  onValueChange?: (value: string) => void;
  classNames?: Record<string, string>;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      label,
      description,
      errorMessage,
      isInvalid,
      isDisabled,
      onValueChange,
      onChange,
      className,
      classNames,
      id,
      ...props
    },
    ref,
  ) => {
    const autoId = useId();
    const textareaId = id ?? autoId;
    const helpId = `${textareaId}-help`;
    return (
      <div className={clsx('group flex w-full flex-col gap-1.5', className)}>
        {label && (
          <label htmlFor={textareaId} className="text-sm font-medium text-foreground">
            {label}
          </label>
        )}
        <textarea
          {...props}
          ref={ref}
          id={textareaId}
          disabled={isDisabled}
          className={clsx(
            'pixb-field-control pixb-textarea min-h-24 w-full resize-y rounded-md border border-divider px-3 py-2 text-base text-foreground outline-none transition-colors placeholder:text-foreground/60 disabled:opacity-50',
            isInvalid && 'border-danger/60 bg-danger/10',
            classNames?.input,
          )}
          onChange={(event) => {
            onChange?.(event);
            onValueChange?.(event.currentTarget.value);
          }}
          aria-invalid={props['aria-invalid'] ?? (!!isInvalid || !!errorMessage || undefined)}
          aria-describedby={
            [props['aria-describedby'], errorMessage || description ? helpId : '']
              .filter(Boolean)
              .join(' ') || undefined
          }
        />
        {(errorMessage || description) && (
          <div
            id={helpId}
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
Textarea.displayName = 'Textarea';

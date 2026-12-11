'use client';

import clsx from 'clsx';
import React, { forwardRef, ReactNode } from 'react';
import { LoadingMark } from './LoadingMark';
import { ActionButton, IconButton } from './ShelfButtons';

type ButtonBaseProps = Omit<React.ComponentProps<'button'>, 'color' | 'disabled'> & {
  color?: 'default' | 'primary' | 'danger';
  fullWidth?: boolean;
  isDisabled?: boolean;
  isLoading?: boolean;
  startContent?: ReactNode;
  endContent?: ReactNode;
  onPress?: (event: React.MouseEvent<HTMLButtonElement>) => void;
};
// Icon-only buttons have no visible text, so they must always name themselves.
export type ButtonProps = ButtonBaseProps &
  ({ isIconOnly: true; 'aria-label': string } | { isIconOnly?: false });

// The prop-driven API over PixB's shared buttons (ShelfButtons), so every button in the app
// shares one look and one motion.
export const Button = forwardRef<HTMLButtonElement, ButtonProps>((buttonProps, ref) => {
  const {
    children,
    className,
    color = 'default',
    fullWidth,
    isDisabled,
    isLoading,
    isIconOnly: _isIconOnly,
    startContent,
    endContent,
    onPress,
    onClick,
    ...props
  } = buttonProps;
  const shared = {
    ...props,
    ref,
    disabled: isDisabled || isLoading,
    'aria-busy': isLoading || undefined,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(event);
      if (!event.defaultPrevented) onPress?.(event);
    },
    className: clsx(color === 'danger' && 'danger-button', fullWidth && 'w-full', className),
  };
  if (buttonProps.isIconOnly)
    return (
      <IconButton {...shared} aria-label={buttonProps['aria-label']}>
        {isLoading ? <LoadingMark size={18} /> : children}
      </IconButton>
    );
  return (
    <ActionButton {...shared} primary={color === 'primary'}>
      {isLoading ? <LoadingMark size={18} /> : startContent}
      {children}
      {endContent}
    </ActionButton>
  );
});
Button.displayName = 'Button';

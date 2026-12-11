'use client';

import clsx from 'clsx';
import { UserIcon } from 'lucide-react';
import { LoadingMark } from './LoadingMark';
import React, { ReactNode, useCallback, useEffect, useState } from 'react';
import { colorClasses, mapColor, type Color, type Size, type Variant } from './primitiveStyles';

export const Alert = ({
  children,
  color = 'default',
  className,
}: {
  children: ReactNode;
  color?: Color;
  variant?: Variant;
  className?: string;
}) => {
  const resolvedColor = mapColor(color);
  return (
    <div
      role="alert"
      className={clsx(
        'rounded-lg border px-3 py-2 text-sm',
        colorClasses[resolvedColor].flat,
        colorClasses[resolvedColor].border,
        className,
      )}
    >
      {children}
    </div>
  );
};

type AvatarProps = {
  src?: string | null;
  name?: string;
  size?: Size;
  radius?: string;
  color?: Color;
  isLoading?: boolean;
  as?: React.ElementType;
  spinner?: ReactNode;
  onPress?: () => void;
  className?: string;
  classNames?: Record<string, string>;
};

const Avatar = ({
  src,
  name,
  className,
  classNames,
  isLoading,
  as: _as,
  spinner,
  onPress,
  ..._props
}: AvatarProps) => {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [src]);

  return (
    <span
      onClick={onPress}
      className={clsx(
        'inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-md bg-content3 text-sm font-semibold text-foreground',
        onPress && 'cursor-pointer',
        classNames?.base,
        className,
      )}
    >
      {isLoading ? (
        spinner || <LoadingMark size={16} className={colorClasses.primary.text} />
      ) : src && !imageError ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={name || ''}
          onError={() => setImageError(true)}
          className={clsx('h-full w-full object-cover', classNames?.img)}
        />
      ) : (
        <UserIcon aria-hidden="true" className="h-[55%] w-[55%] text-foreground/60" />
      )}
    </span>
  );
};
export { Avatar };

export const useDisclosure = (initialOpen = false) => {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const onOpen = useCallback(() => setIsOpen(true), []);
  const onClose = useCallback(() => setIsOpen(false), []);
  const onOpenChange = useCallback((open?: boolean) => {
    setIsOpen((current) => (typeof open === 'boolean' ? open : !current));
  }, []);
  const getButtonProps = useCallback((props: Record<string, unknown> = {}) => props, []);
  const getDisclosureProps = useCallback((props: Record<string, unknown> = {}) => props, []);
  return {
    isOpen,
    onOpen,
    onClose,
    onOpenChange,
    isControlled: false,
    getButtonProps,
    getDisclosureProps,
  };
};

export { Button, type ButtonProps } from './PrimitiveButton';
export { Input, type InputProps, type TextInputProps } from './PrimitiveInput';
export { Checkbox, Slider } from './PrimitiveChecks';
export { Modal, ModalContent } from './PrimitiveModal';
export { ModalBody, ModalFooter, ModalHeader } from './PrimitiveModalParts';
export { addToast, ToastProvider } from './PrimitiveToast';
export type { ToastColor, ToastOptions } from './primitiveToastTypes';

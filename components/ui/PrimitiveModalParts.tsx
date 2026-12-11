'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import React, { ReactNode } from 'react';
import { Button } from './PrimitiveButton';

export const ModalHeader = ({
  children,
  className,
  hideCloseButton = false,
}: {
  children: ReactNode;
  className?: string;
  hideCloseButton?: boolean;
}) => {
  const tc = useTranslations('common');

  return (
    <DialogPrimitive.Title
      className={clsx(
        'pixb-modal-header flex items-center gap-3 border-b border-divider px-5 py-4 text-base font-semibold text-foreground',
        className,
      )}
    >
      {children}
      {!hideCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button isIconOnly aria-label={tc('close')} className="-mr-2 ml-auto">
            <X size={18} />
          </Button>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Title>
  );
};
export const ModalBody = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    className={clsx(
      'pixb-modal-body flex-1 overflow-auto px-5 py-4 text-sm text-foreground',
      className,
    )}
  >
    {children}
  </div>
);
export const ModalFooter = ({
  children,
  className,
  leading,
}: {
  children: ReactNode;
  className?: string;
  leading?: ReactNode;
}) => (
  <div
    className={clsx(
      'pixb-modal-footer flex justify-end gap-2 border-t border-divider px-5 py-4',
      className,
    )}
  >
    {leading}
    <div className="dialog-actions">{children}</div>
  </div>
);

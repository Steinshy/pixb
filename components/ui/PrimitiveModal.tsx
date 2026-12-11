'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import React, { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { interactionAt, returnFocus, type Interaction } from '@/lib/utils/focusReturn';

type ModalContextValue = {
  isOpen?: boolean;
  size?: string;
  mobilePresentation?: 'sheet' | 'fullscreen';
  classNames?: Record<string, string>;
  isDismissable?: boolean;
  onDismiss?: () => void;
};
const ModalContext = createContext<ModalContextValue>({});

type ModalProps = {
  children: ReactNode;
  isOpen: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  size?: string;
  mobilePresentation?: 'sheet' | 'fullscreen';
  backdrop?: string;
  placement?: string;
  scrollBehavior?: string;
  isDismissable?: boolean;
  classNames?: Record<string, string>;
};

const Modal = ({
  children,
  isOpen,
  onClose,
  onOpenChange,
  size,
  mobilePresentation,
  classNames,
  isDismissable = true,
}: ModalProps) => (
  <DialogPrimitive.Root
    open={isOpen}
    // Without a Radix trigger, the dialog only reports requests to close.
    onOpenChange={(open) => {
      onOpenChange?.(open);
      onClose?.();
    }}
  >
    <ModalContext.Provider
      value={{
        isOpen,
        size,
        mobilePresentation,
        classNames,
        isDismissable,
        onDismiss: () => {
          onOpenChange?.(false);
          onClose?.();
        },
      }}
    >
      {children}
    </ModalContext.Provider>
  </DialogPrimitive.Root>
);
export { Modal };

const modalSizeClass = (size?: string) =>
  size === 'sm'
    ? 'max-w-md'
    : size === 'md'
      ? 'max-w-lg'
      : size === 'xl'
        ? 'max-w-3xl'
        : size === 'full'
          ? 'max-w-[calc(100vw-2rem)]'
          : 'max-w-2xl';

export const ModalContent = ({
  children,
  className,
  onClick,
  onDoubleClick,
  onMouseDown,
  onPointerDown,
  onPointerDownOutside,
  onInteractOutside,
  onEscapeKeyDown,
  onCloseAutoFocus,
  onKeyDownCapture,
  onPointerDownCapture,
  returnFocusTo,
  ...props
}: {
  children: ReactNode;
  className?: string;
  /** Where focus goes when the modal closes, when that is not the element that opened it. */
  returnFocusTo?: React.RefObject<HTMLElement | null>;
} & React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>) => {
  const { isOpen, size, mobilePresentation, classNames, isDismissable, onDismiss } =
    useContext(ModalContext);
  // These modals open without a Radix Trigger, so Radix has nowhere to return focus on close.
  // Remember what was focused when the modal opened and return there, like the shelf Dialog.
  // It is read while rendering the opening, before an autoFocus field inside takes focus.
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  // The last way the user acted on this modal decides whether returned focus shows its ring;
  // until they act on it, the way they opened it does.
  const [openedWith, setOpenedWith] = useState<Interaction>('pointer');
  const interaction = useRef<Interaction | null>(null);
  if (Boolean(isOpen) !== wasOpen) {
    setWasOpen(Boolean(isOpen));
    if (isOpen && typeof document !== 'undefined') {
      const active = document.activeElement;
      const target = active instanceof HTMLElement && active !== document.body ? active : null;
      setOpener(target);
      setOpenedWith(interactionAt(target));
    }
  }
  useEffect(() => {
    if (isOpen) interaction.current = null;
  }, [isOpen]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted) return null;
  return createPortal(
    <>
      <DialogPrimitive.Overlay
        className={clsx('pixb-modal-overlay fixed inset-0 z-50', classNames?.backdrop)}
        onPointerDown={() => {
          interaction.current = 'pointer';
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (isDismissable) onDismiss?.();
        }}
      />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        data-mobile-presentation={mobilePresentation}
        className={clsx(
          'pixb-modal-content fixed left-1/2 top-1/2 z-50 flex max-h-[85dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-divider bg-content1 text-foreground',
          modalSizeClass(size),
          classNames?.base,
          classNames?.wrapper,
          className,
        )}
        onClick={(event) => {
          onClick?.(event);
          event.stopPropagation();
        }}
        onDoubleClick={(event) => {
          onDoubleClick?.(event);
          event.stopPropagation();
        }}
        onMouseDown={(event) => {
          onMouseDown?.(event);
          event.stopPropagation();
        }}
        onPointerDown={(event) => {
          onPointerDown?.(event);
          event.stopPropagation();
        }}
        onPointerDownCapture={(event) => {
          interaction.current = 'pointer';
          onPointerDownCapture?.(event);
        }}
        onKeyDownCapture={(event) => {
          interaction.current = 'keyboard';
          onKeyDownCapture?.(event);
        }}
        onPointerDownOutside={(event) => {
          onPointerDownOutside?.(event);
          if (!isDismissable) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          onInteractOutside?.(event);
          if (!isDismissable) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event);
          if (!isDismissable) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          const target = returnFocusTo?.current ?? opener;
          if (target?.isConnected && !target.closest('[inert]'))
            returnFocus(target, interaction.current ?? openedWith);
        }}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </>,
    document.body,
  );
};

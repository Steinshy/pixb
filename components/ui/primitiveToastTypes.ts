import type { ReactNode } from 'react';
import type { Color } from './primitiveStyles';

export type ToastColor = Color;
/** One thing to do about the message, such as Undo. Pressing it closes the message. */
export type ToastAction = { label: string; onPress: () => void };
export type ToastOptions = {
  title: ReactNode;
  description?: ReactNode;
  color?: ToastColor;
  icon?: ReactNode;
  timeout?: number;
  action?: ToastAction;
};

const LIFETIME_MS = 4500;
// Long enough to notice a mistake and reach the button.
const ACTION_LIFETIME_MS = 10_000;
export const toastLifetime = (toast: ToastOptions) =>
  toast.timeout ?? (toast.action ? ACTION_LIFETIME_MS : LIFETIME_MS);

export type ToastPlacement =
  'top-right' | 'top-center' | 'bottom-right' | 'bottom-center' | 'bottom-left';
export const toastPlacementClasses: Record<ToastPlacement, string> = {
  'top-right': 'right-4 items-end',
  'top-center': 'left-1/2 -translate-x-1/2 items-center',
  'bottom-right': 'right-4 items-end',
  'bottom-center': 'left-1/2 -translate-x-1/2 items-center',
  'bottom-left': 'left-4 items-start',
};

export type ToastProviderProps = {
  maxVisibleToasts?: number;
  placement?: ToastPlacement;
  toastOffset?: number;
};

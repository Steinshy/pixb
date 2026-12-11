import type { ReactNode } from 'react';
import type { Color } from './primitiveStyles';

export type ToastColor = Color;
export type ToastOptions = {
  title: ReactNode;
  description?: ReactNode;
  color?: ToastColor;
  icon?: ReactNode;
  timeout?: number;
};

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

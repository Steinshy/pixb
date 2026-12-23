'use client';

import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { useTranslations } from 'next-intl';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { mapColor } from './primitiveStyles';
import { ToastActionButton } from './ToastActionButton';
import {
  toastLifetime,
  toastPlacementClasses,
  type ToastOptions,
  type ToastProviderProps,
} from './primitiveToastTypes';

type ToastPhase = 'entering' | 'visible' | 'exiting';
type ToastRecord = ToastOptions & { id: number; phase: ToastPhase };
type ToastPayload = ToastOptions & { id: number };
let toastId = 0;
let toastListeners: Array<(toast: ToastPayload) => void> = [];

export const addToast = (toast: ToastOptions) => {
  const record = { ...toast, id: ++toastId };
  toastListeners.forEach((listener) => listener(record));
};

export const ToastProvider = ({
  maxVisibleToasts = 3,
  placement = 'bottom-center',
  toastOffset = 28,
}: ToastProviderProps) => {
  const t = useTranslations('common');
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const timers = useRef(new Set<number>());
  const frames = useRef(new Set<number>());
  const lifetimes = useRef(new Map<number, number>());
  const schedule = useCallback((callback: () => void, delay: number) => {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      callback();
    }, delay);
    timers.current.add(timer);
    return timer;
  }, []);
  const nextFrame = useCallback((callback: () => void) => {
    const frame = requestAnimationFrame(() => {
      frames.current.delete(frame);
      callback();
    });
    frames.current.add(frame);
  }, []);
  useEffect(() => {
    setPortalContainer(document.body);
    return () => {
      timers.current.forEach((timer) => clearTimeout(timer));
      frames.current.forEach((frame) => cancelAnimationFrame(frame));
    };
  }, []);
  const placementClass = toastPlacementClasses[placement];
  const isTopPlacement = placement.startsWith('top');

  const dismissToast = useCallback(
    (toastIdToDismiss: number) => {
      const lifetime = lifetimes.current.get(toastIdToDismiss);
      if (lifetime !== undefined) {
        clearTimeout(lifetime);
        timers.current.delete(lifetime);
        lifetimes.current.delete(toastIdToDismiss);
      }
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        setToasts((current) => current.filter((item) => item.id !== toastIdToDismiss));
        return;
      }
      setToasts((current) =>
        current.map((toast) =>
          toast.id === toastIdToDismiss && toast.phase !== 'exiting'
            ? { ...toast, phase: 'exiting' }
            : toast,
        ),
      );
      schedule(() => {
        setToasts((current) => current.filter((item) => item.id !== toastIdToDismiss));
      }, 240);
    },
    [schedule],
  );

  useEffect(() => {
    const listener = (toast: ToastPayload) => {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const toastWithPhase: ToastRecord = { ...toast, phase: reduced ? 'visible' : 'entering' };

      setToasts((current) => [...current, toastWithPhase].slice(-maxVisibleToasts));
      if (!reduced)
        nextFrame(() => {
          nextFrame(() => {
            setToasts((current) =>
              current.map((item) =>
                item.id === toast.id && item.phase === 'entering'
                  ? { ...item, phase: 'visible' }
                  : item,
              ),
            );
          });
        });
      const lifetime = schedule(() => {
        dismissToast(toast.id);
      }, toastLifetime(toast));
      lifetimes.current.set(toast.id, lifetime);
    };
    toastListeners = [...toastListeners, listener];
    return () => {
      toastListeners = toastListeners.filter((item) => item !== listener);
    };
  }, [dismissToast, maxVisibleToasts, schedule, nextFrame]);

  // Animated ancestors establish a containing block for fixed descendants.
  // Keep viewport notifications outside page transitions and clipping surfaces.
  if (!portalContainer) return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        'pixb-toast-viewport pointer-events-none fixed z-9999 flex flex-col gap-2.5',
        placementClass,
      )}
      data-placement={placement}
      style={
        {
          '--toast-offset': `${toastOffset}px`,
          [isTopPlacement ? 'top' : 'bottom']: isTopPlacement
            ? `calc(${toastOffset}px + env(safe-area-inset-top))`
            : undefined,
        } as React.CSSProperties
      }
    >
      {toasts.map((toast) => {
        const color = mapColor(toast.color);
        const Icon =
          color === 'success'
            ? Check
            : color === 'danger' || color === 'warning'
              ? TriangleAlert
              : Info;
        const pause = () => {
          const lifetime = lifetimes.current.get(toast.id);
          if (lifetime !== undefined) {
            clearTimeout(lifetime);
            timers.current.delete(lifetime);
            lifetimes.current.delete(toast.id);
          }
        };
        const resume = () => {
          if (toast.phase === 'exiting') return;
          pause();
          lifetimes.current.set(
            toast.id,
            schedule(() => dismissToast(toast.id), toastLifetime(toast)),
          );
        };
        return (
          <div
            key={toast.id}
            className={clsx('pixb-toast', `pixb-toast-${toast.phase}`)}
            data-placement={placement}
            data-color={color}
            onMouseEnter={pause}
            onMouseLeave={(event) => {
              if (!event.currentTarget.contains(document.activeElement)) resume();
            }}
            onFocus={pause}
            onBlur={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget) &&
                !event.currentTarget.matches(':hover')
              )
                resume();
            }}
            inert={toast.phase === 'exiting'}
            aria-hidden={toast.phase === 'exiting' || undefined}
          >
            <div className="pixb-toast-icon" aria-hidden="true">
              {toast.icon ?? <Icon size={18} strokeWidth={1.8} />}
            </div>
            <div className="pixb-toast-copy">
              <div className="pixb-toast-title">{toast.title}</div>
              {toast.description && (
                <div className="pixb-toast-description">{toast.description}</div>
              )}
            </div>
            <ToastActionButton action={toast.action} onDismiss={() => dismissToast(toast.id)} />
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="pixb-toast-close"
              aria-label={t('close')}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>,
    portalContainer,
  );
};

'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, Upload } from 'lucide-react';
import styles from '../StorageUsage.module.css';
import { returnFocus } from '@/lib/utils/focusReturn';
import { TextButton } from '@/components/ui/ShelfButtons';
import type { StorageUsage } from './useStorageUsage';

export function StorageDisclosure({
  usage,
  id,
  root,
}: {
  usage: StorageUsage;
  id: string;
  root: RefObject<HTMLDivElement | null>;
}) {
  const { t, bytes, total, used, ratio, remaining, summary, pendingBytes, pendingFileCount } =
    usage;
  const disclosure = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const visible = open || peek;

  useLayoutEffect(() => {
    if (!visible) return;
    const position = () => {
      if (!root.current || !details.current) return;
      const right = root.current.getBoundingClientRect().right;
      const width = details.current.offsetWidth;
      const left = Math.max(16, Math.min(right - width, window.innerWidth - width - 16));
      details.current.style.setProperty('--storage-right', `${right - left - width}px`);
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [visible, ratio]);

  useEffect(() => {
    if (!visible) return;
    const close = () => {
      setOpen(false);
      setPeek(false);
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !disclosure.current?.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (details.current?.contains(document.activeElement))
        returnFocus(trigger.current, 'keyboard');
      close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('blur', close);
    };
  }, [visible]);

  return (
    <div
      ref={disclosure}
      className={styles.disclosure}
      onMouseEnter={() => setPeek(true)}
      onMouseLeave={() => setPeek(false)}
      onFocus={() => setPeek(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
          setPeek(false);
        }
      }}
    >
      <span className="sr-only" id={`${id}-summary`}>
        {summary}
      </span>
      <button
        ref={trigger}
        className={styles.capacity}
        aria-label={t('detailsLabel', { usage: summary })}
        aria-expanded={visible}
        aria-controls={`${id}-details`}
        onClick={() => {
          setOpen(!open);
          setPeek(false);
          if (!open) void usage.refreshQuota();
        }}
      >
        <span>
          {total === null
            ? '∞'
            : usage.format.number(ratio, { style: 'percent', maximumFractionDigits: 0 })}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <div
        ref={details}
        className={styles.details}
        id={`${id}-details`}
        data-open={visible}
        inert={!visible}
        role="region"
        aria-label={t('title')}
      >
        <div className={styles.detailsHeading}>
          <span>{t('title')}</span>
          <span>{total === null ? t('unlimited') : bytes(total)}</span>
        </div>
        <strong>
          {bytes(used)} <small>{t('used')}</small>
        </strong>
        <p>{remaining === null ? t('noLimit') : t('remaining', { amount: bytes(remaining) })}</p>
        {(pendingBytes > 0 || pendingFileCount > 0) && (
          <div className={styles.queueSummary} role="group" aria-label={t('queueLabel')}>
            <Upload size={15} aria-hidden="true" />
            <span>{bytes(pendingBytes)}</span>
            {pendingFileCount > 0 && (
              <>
                <span className={styles.queueSeparator} aria-hidden="true" />
                <span>{t('filesRemaining', { count: pendingFileCount })}</span>
              </>
            )}
          </div>
        )}
        {usage.quotaError && (
          <p className={styles.refreshError}>
            {t('refreshFailed')}{' '}
            <TextButton onClick={() => void usage.refreshQuota()}>{t('retry')}</TextButton>
          </p>
        )}
      </div>
    </div>
  );
}

'use client';

import { useId, useRef, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine, Plus, X } from 'lucide-react';
import styles from './StorageUsage.module.css';
import { ActionButton, IconButton } from '@/components/ui/ShelfButtons';
import { StorageDisclosure } from './storage-usage/StorageDisclosure';
import { useStorageUsage } from './storage-usage/useStorageUsage';
import { useStorageWave } from './storage-usage/useStorageWave';

/** The header disclosure keeps exact usage reachable without crowding the mobile navigation. */
export function StorageUploadControl({
  collection,
  header = false,
}: {
  collection?: string;
  header?: boolean;
}) {
  const usage = useStorageUsage();
  const shelf = useTranslations('shelf');
  const { quota, total, used, ratio, pendingBytes } = usage;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const { wave, hoverWave, interaction, moveWave } = useStorageWave(used, pendingBytes);

  if (header && !quota) return null;
  const liquidStyle = {
    '--liquid-y': `${44 - Math.min(ratio, 1) * 44}px`,
    '--projected-y': `${44 - (total === null ? 0 : Math.min((used + pendingBytes) / total, 1)) * 44}px`,
  } as CSSProperties;

  return (
    <div ref={root} className={`${styles.control}${header ? ` ${styles.header}` : ''}`}>
      {!header && (
        <ActionButton
          className={`upload-button ${styles.liquidButton}`}
          data-limited={total !== null}
          aria-label={shelf('upload')}
          title={shelf('upload')}
          aria-describedby={quota ? `${id}-summary` : undefined}
          onClick={() => usage.choose(collection)}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'mouse') return;
            interaction.current.hover = true;
            moveWave();
          }}
          onPointerLeave={() => {
            interaction.current.hover = false;
            moveWave();
          }}
          onFocus={(event) => {
            if (!event.currentTarget.matches(':focus-visible')) return;
            interaction.current.focus = true;
            moveWave();
          }}
          onBlur={() => {
            interaction.current.focus = false;
            moveWave();
          }}
          style={liquidStyle}
        >
          {total !== null && (
            <svg
              className={styles.liquid}
              viewBox="0 0 140 44"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <g ref={hoverWave} className={styles.hoverWave}>
                <g className={styles.projected} style={{ opacity: pendingBytes ? 1 : 0 }}>
                  <path d="M-20 1Q0-3 20 1T60 1T100 1T140 1T180 1V60H-20Z" />
                </g>
                <g className={styles.level} style={{ opacity: used ? 1 : 0 }}>
                  <g ref={wave}>
                    <path d="M-20 1Q0-3 20 1T60 1T100 1T140 1T180 1V60H-20Z" />
                  </g>
                </g>
              </g>
            </svg>
          )}
          {usage.dragging ? (
            <ArrowDownToLine size={16} strokeWidth={1.8} aria-hidden="true" />
          ) : (
            <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
          )}
          <span>{shelf('upload')}</span>
        </ActionButton>
      )}
      {quota && <StorageDisclosure usage={usage} id={id} root={root} />}
    </div>
  );
}

export function StorageNotice() {
  const { t, bytes, remaining, ratio, quotaIssue, dismissQuotaIssue } = useStorageUsage();
  if (!quotaIssue && ratio < 0.9) return null;
  return (
    <div className={styles.notice} data-error={quotaIssue}>
      <span role="status">
        {quotaIssue
          ? t('selectionExceeded')
          : ratio >= 1
            ? t('full')
            : // A limited quota is the only way to be almost full, so remaining is known.
              t('almostFull', { amount: bytes(remaining as number) })}
      </span>
      {quotaIssue && (
        <IconButton onClick={dismissQuotaIssue} aria-label={t('dismiss')}>
          <X size={16} />
        </IconButton>
      )}
    </div>
  );
}

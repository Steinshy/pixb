'use client';

import { useTranslations } from 'next-intl';
import { FlaskConical } from 'lucide-react';
import { REPOSITORY_URL } from '@/lib/utils/links';
import { useShelfUploads } from './ShelfUploads';

/** Tells demo visitors where they are, and where to get their own PixB. */
export function DemoBanner() {
  const t = useTranslations('shelf');
  const { readOnly } = useShelfUploads();
  return (
    <aside className="demo-banner" aria-label={t('demoTitle')}>
      <span className="demo-banner-icon" aria-hidden="true">
        <FlaskConical size={18} />
      </span>
      <div className="demo-banner-copy">
        <strong>{t('demoTitle')}</strong>
        <p>{t(readOnly ? 'demoNotice' : 'demoNoticeUploads')}</p>
      </div>
      <a className="button demo-banner-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
        {t('demoGetPixb')}
      </a>
    </aside>
  );
}

'use client';

import { useTranslations } from 'next-intl';
import { WEBSITE_URL } from '@/lib/utils/links';
import { PixbMark } from './Brand';

/** What visitors of a shared link see: where it comes from, and nothing about this server. */
export function SharedFooter() {
  const t = useTranslations('shelf');
  return (
    <footer className="site-footer shared-footer">
      <PixbMark />
      <p>
        {t.rich('sharedWith', {
          site: (name) => (
            <a href={WEBSITE_URL} target="_blank" rel="noreferrer" title={t('websiteTitle')}>
              {name}
            </a>
          ),
        })}
      </p>
    </footer>
  );
}

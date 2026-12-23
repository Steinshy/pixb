'use client';

import { useTranslations } from 'next-intl';
import { ArrowUpRight, BookOpen, CodeXml } from 'lucide-react';
import { REPOSITORY_URL, WEBSITE_URL } from '@/lib/utils/links';
import { PixbMark } from './Brand';

export function SiteFooter({
  className = '',
  version,
}: {
  className?: string;
  /** The running release; left out wherever people are not signed in. */
  version?: string;
}) {
  const t = useTranslations('shelf');
  return (
    <footer className={`site-footer ${className}`}>
      <nav className="footer-links" aria-label={t('footerLinks')}>
        <a href={REPOSITORY_URL} target="_blank" rel="noreferrer" title={t('gitHubTitle')}>
          <CodeXml size={14} aria-hidden="true" />
          <span>{t('gitHub')}</span>
        </a>
        <a
          href={`${WEBSITE_URL}docs/`}
          target="_blank"
          rel="noreferrer"
          title={t('documentationTitle')}
        >
          <BookOpen size={14} aria-hidden="true" />
          <span>{t('documentation')}</span>
        </a>
      </nav>
      <div className="footer-attribution">
        <div className="footer-identity">
          {version ? (
            <a
              className="footer-version"
              href={`${REPOSITORY_URL}/releases/tag/v${version}`}
              target="_blank"
              rel="noreferrer"
              aria-label={t('whatsNewTitle', { version })}
            >
              <PixbMark />
              <span>{t('footerVersion', { version })}</span>
              <span className="footer-version-more">
                <span>
                  {t('whatsNew')}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </span>
              </span>
            </a>
          ) : (
            <>
              <PixbMark />
              <span>{t('footerCopyright', { year: new Date().getFullYear() })}</span>
            </>
          )}
        </div>
        <p>
          {t.rich('footerCredit', {
            author: (name) => (
              <a
                href="https://vulptik.dev"
                target="_blank"
                rel="noreferrer"
                title={t('authorBlog')}
              >
                {name}
              </a>
            ),
          })}
        </p>
      </div>
    </footer>
  );
}

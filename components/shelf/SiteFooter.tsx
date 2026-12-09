'use client';

import { useTranslations } from 'next-intl';
import { BookOpen, Star } from 'lucide-react';
import { PixbMark } from './Brand';

export function SiteFooter({ className = '' }: { className?: string }) {
  const t = useTranslations('shelf');
  return (
    <footer className={`site-footer ${className}`}>
      <nav className="footer-links" aria-label={t('footerLinks')}>
        <a
          href="https://github.com/Vulptik/pixb"
          target="_blank"
          rel="noreferrer"
          title={t('starOnGitHubTitle')}
        >
          <Star size={14} aria-hidden="true" />
          <span>{t('starOnGitHub')}</span>
        </a>
        <a
          href="https://vulptik.github.io/pixb/docs/"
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
          <PixbMark />
          <span>{t('footerCopyright', { year: new Date().getFullYear() })}</span>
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

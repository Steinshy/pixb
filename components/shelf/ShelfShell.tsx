'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Images, Heart, Layers } from 'lucide-react';
import { useShelfUploads } from './ShelfUploads';
import { Brand } from './Brand';
import { DemoBanner } from './DemoBanner';
import { SiteFooter } from './SiteFooter';
import { AccountMenu } from './AccountMenu';
import { BackToTop } from './BackToTop';
import { ThemeToggle } from './AppearanceControls';
import { LanguageMenu } from './LanguageControls';
import { StorageNotice, StorageUploadControl } from './StorageUsage';

const destinations = [
  { href: '/', label: 'library', icon: Images },
  { href: '/favorites', label: 'favorites', icon: Heart },
  { href: '/collections', label: 'collections', icon: Layers },
] as const;
export function ShelfShell({
  children,
  username,
  demo = false,
  version,
}: {
  children: React.ReactNode;
  username: string;
  /** A shared demo account: say so, and switch off signing out. */
  demo?: boolean;
  version?: string;
}) {
  const t = useTranslations('shelf'),
    path = usePathname();
  const uploads = useShelfUploads();
  const collection = /^\/collections\/(\d+)$/.exec(path)?.[1];
  const activeIndex = destinations.findIndex(({ href }) =>
    href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`),
  );
  // The first welcome uses the same quiet shell as account creation. Keep the
  // surrounding upload provider mounted so its picker survives entering Library.
  if (path === '/welcome') return <>{children}</>;
  return (
    <div className="shelf" data-dragging={uploads.dragging || undefined}>
      <header className="topbar">
        <Link href="/" className="topbar-brand">
          <Brand />
        </Link>
        <LanguageMenu />
        <ThemeToggle />
        <StorageUploadControl header />
        <AccountMenu username={username} demo={demo} />
      </header>
      <main className="content">
        <nav className="toolbar" aria-label={t('navigation')}>
          <div className="tabs">
            <span
              className="mobile-nav-indicator"
              aria-hidden="true"
              data-active={activeIndex >= 0}
              style={{ transform: `translateX(${Math.max(0, activeIndex) * 100}%)` }}
            />
            {destinations.map(({ href, label, icon: Icon }, index) => (
              <Link
                key={href}
                className={activeIndex === index ? 'active' : ''}
                aria-current={activeIndex === index ? 'page' : undefined}
                href={href}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{t(label)}</span>
              </Link>
            ))}
          </div>
          <StorageUploadControl collection={collection} />
        </nav>
        {demo && <DemoBanner />}
        <StorageNotice />
        <div className="shelf-view" key={path}>
          {children}
        </div>
        <BackToTop />
      </main>
      <SiteFooter className="shelf-footer" version={version} />
    </div>
  );
}

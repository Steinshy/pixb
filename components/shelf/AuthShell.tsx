'use client';
import Link from 'next/link';
import { ThemeToggle } from './AppearanceControls';
import { LanguageMenu } from './LanguageControls';
import { Brand } from './Brand';
import { SiteFooter } from './SiteFooter';
import { AmbientBackground } from './AmbientBackground';
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-shell">
      <AmbientBackground />
      <header>
        <Link href="/" className="topbar-brand" aria-label="PixB">
          <Brand />
        </Link>
        <div className="auth-actions">
          <LanguageMenu />
          <ThemeToggle />
        </div>
      </header>
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}

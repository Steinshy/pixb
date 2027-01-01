'use client';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUp } from 'lucide-react';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { IconButton } from '@/components/ui/ShelfButtons';

/** Appears once the page is scrolled more than a screen down, and glides back to its top. */
export function BackToTop() {
  const t = useTranslations('shelf');
  const [present, setPresent] = useState(false);
  useEffect(() => {
    const update = () => setPresent(window.scrollY > window.innerHeight);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return (
    <div className="back-to-top">
      <MotionPresence
        present={present}
        getExitFocus={() => document.querySelector<HTMLElement>('.topbar-brand')}
      >
        <IconButton
          className="back-to-top-button"
          aria-label={t('backToTop')}
          title={t('backToTop')}
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                ? 'instant'
                : 'smooth',
            })
          }
        >
          <ArrowUp size={19} aria-hidden="true" />
        </IconButton>
      </MotionPresence>
    </div>
  );
}

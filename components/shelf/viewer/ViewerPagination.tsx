'use client';

import { useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { IconButton } from '@/components/ui/ShelfButtons';

/** The phone viewer's previous and next arrows, over the file. */
export function ViewerPagination({
  canPrevious,
  canNext,
  loadingNext,
  onNavigate,
}: {
  canPrevious: boolean;
  canNext: boolean;
  loadingNext: boolean;
  onNavigate: (direction: -1 | 1) => void;
}) {
  const t = useTranslations('shelf');
  return (
    <nav className="mobile-viewer-pagination" aria-label={t('viewerNavigation')}>
      <IconButton disabled={!canPrevious} aria-label={t('previous')} onClick={() => onNavigate(-1)}>
        <ArrowLeft size={19} />
      </IconButton>
      <IconButton
        disabled={!canNext || loadingNext}
        aria-busy={loadingNext || undefined}
        aria-label={t('next')}
        onClick={() => onNavigate(1)}
      >
        <ArrowRight size={19} />
      </IconButton>
    </nav>
  );
}

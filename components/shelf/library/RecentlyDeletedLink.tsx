import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Trash2 } from 'lucide-react';
import { MotionPresence } from '@/components/ui/MotionPresence';

/** A quiet way to deleted files; it only shows while there are some. */
export function RecentlyDeletedLink({ count }: { count: number }) {
  const t = useTranslations('shelf');
  return (
    <MotionPresence present={count > 0} animateInitial={false} className="recently-deleted-link">
      <Link className="text-button" href="/collections/deleted">
        <Trash2 size={14} aria-hidden="true" />
        {t('recentlyDeleted')}
        <span className="recently-deleted-count">
          <span aria-hidden="true">{count}</span>
          <span className="sr-only">{t('count', { count })}</span>
        </span>
      </Link>
    </MotionPresence>
  );
}

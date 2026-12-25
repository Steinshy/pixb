import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { formatFileSize } from '@/lib/utils/fileSize';
import type { ImportProgress } from './types';

/** Words and numbers shared by the pages and the line of an import. */
export function useImportText() {
  const t = useTranslations('import');
  const locale = useLocale();
  const format = useFormatter();
  return {
    t,
    size: (bytes: number) => formatFileSize(bytes, locale),
    /** "3,204" and "9,812": files that are settled, one way or another, and all of them. */
    counts: ({
      added,
      existing,
      failed,
      total,
    }: Pick<ImportProgress, 'added' | 'existing' | 'failed' | 'total'>) => ({
      done: format.number(added + existing + failed),
      total: format.number(total),
    }),
  };
}

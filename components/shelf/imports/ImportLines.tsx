import type { ReactNode } from 'react';
import clsx from 'clsx';
import { useTranslations } from 'next-intl';

type LineKey =
  | 'photos'
  | 'albums'
  | 'withoutDetails'
  | 'trashed'
  | 'outside'
  | 'driveMedia'
  | 'driveOther'
  | 'added'
  | 'existing'
  | 'failed';

/** One line per number, without the zeros. */
export function ImportLines({
  lines,
}: {
  /** `control` stands at the end of its line, beside the words. */
  lines: { key: LineKey; count: number; hint?: string; control?: ReactNode }[];
}) {
  const t = useTranslations('import');
  return (
    <ul className="import-lines">
      {lines
        .filter(({ count }) => count > 0)
        .map(({ key, count, hint, control }) => {
          const words = (
            <>
              <strong>{t(key, { count })}</strong>
              {hint && <small>{hint}</small>}
            </>
          );
          return (
            <li className={clsx('import-line', control && 'import-choice')} key={key}>
              {control ? <div>{words}</div> : words}
              {control}
            </li>
          );
        })}
    </ul>
  );
}

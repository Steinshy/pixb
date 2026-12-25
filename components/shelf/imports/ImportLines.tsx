import { useTranslations } from 'next-intl';

type LineKey =
  'photos' | 'albums' | 'withoutDetails' | 'trashed' | 'outside' | 'added' | 'existing' | 'failed';

/** One line per number, without the zeros. */
export function ImportLines({
  lines,
}: {
  lines: { key: LineKey; count: number; hint?: string }[];
}) {
  const t = useTranslations('import');
  return (
    <ul className="import-lines">
      {lines
        .filter(({ count }) => count > 0)
        .map(({ key, count, hint }) => (
          <li className="import-line" key={key}>
            <strong>{t(key, { count })}</strong>
            {hint && <small>{hint}</small>}
          </li>
        ))}
    </ul>
  );
}

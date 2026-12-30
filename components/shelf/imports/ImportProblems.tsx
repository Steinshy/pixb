import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { MotionDetails } from '@/components/ui/MotionDetails';

/** The files that couldn't be added, one by one, and how many more there are. */
export function ImportProblems({
  problems,
  more,
}: {
  problems: { name: string; text: string }[];
  more: number;
}) {
  const t = useTranslations('import');
  if (!problems.length) return null;
  return (
    <MotionDetails className="settings-disclosure">
      <summary>
        {t('problems')}
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <ul className="import-lines settings-disclosure-body">
        {problems.map(({ name, text }, index) => (
          // Two files can share a name and a reason; the list never changes order.
          <li className="import-line" key={`${index}:${name}`}>
            <strong>{name}</strong>
            <small>{text}</small>
          </li>
        ))}
        {more > 0 && <li className="import-line">{t('problemsMore', { count: more })}</li>}
      </ul>
    </MotionDetails>
  );
}

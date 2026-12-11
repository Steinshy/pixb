import { useEffect, useRef, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Link2 } from 'lucide-react';

export function LibraryFilters({
  type,
  onType,
  sharedOnly,
  onSharedOnly,
  sharingFilter,
}: {
  type: string;
  onType: (type: string) => void;
  sharedOnly: boolean;
  onSharedOnly: (sharedOnly: boolean) => void;
  sharingFilter: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('shelf');
  const typeFilters = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = typeFilters.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !chosen || strip.scrollWidth <= strip.clientWidth) return;
    const start = chosen.offsetLeft;
    const end = start + chosen.offsetWidth;
    const left =
      start < strip.scrollLeft + 8
        ? Math.max(0, start - 8)
        : end > strip.scrollLeft + strip.clientWidth - 20
          ? end - strip.clientWidth + 20
          : strip.scrollLeft;
    strip.scrollTo({
      left,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [type, t]);
  return (
    <div className="filters">
      <div
        className="file-type-filters"
        ref={typeFilters}
        role="group"
        aria-label={t('fileTypeFilter')}
      >
        {(['all', 'image', 'video', 'audio', 'document', 'other'] as const).map((kind) => (
          <button
            key={kind}
            className={type === kind ? 'chosen' : ''}
            onClick={() => onType(kind)}
            aria-pressed={type === kind}
          >
            {t(`type_${kind}`)}
          </button>
        ))}
      </div>
      <button
        ref={sharingFilter}
        className={`sharing-filter${sharedOnly ? ' chosen' : ''}`}
        aria-pressed={sharedOnly}
        title={t('sharedFilterHint')}
        onClick={() => onSharedOnly(!sharedOnly)}
      >
        <Link2 size={15} aria-hidden="true" />
        {t('shared')}
      </button>
    </div>
  );
}

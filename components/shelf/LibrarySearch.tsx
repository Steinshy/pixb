'use client';

import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function LibrarySearch({
  value,
  onChange,
  scope = 'files',
}: {
  value: string;
  onChange: (value: string) => void;
  scope?: 'files' | 'collections';
}) {
  const t = useTranslations('shelf');
  return (
    <label className="search library-search">
      <Search size={16} aria-hidden="true" />
      <input
        aria-label={t(scope === 'collections' ? 'searchCollectionsLabel' : 'searchLabel')}
        placeholder={t(scope === 'collections' ? 'searchCollections' : 'search')}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button type="button" aria-label={t('clearSearch')} onClick={() => onChange('')}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </label>
  );
}

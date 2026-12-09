'use client';

import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/primitives';
import { IconButton } from '@/components/ui/ShelfButtons';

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
    <Input
      type="search"
      className="library-search"
      classNames={{ inputWrapper: 'library-search-control', input: 'library-search-input' }}
      aria-label={t(scope === 'collections' ? 'searchCollectionsLabel' : 'searchLabel')}
      placeholder={t(scope === 'collections' ? 'searchCollections' : 'search')}
      value={value}
      startContent={<Search size={16} aria-hidden="true" />}
      endContent={
        value ? (
          <IconButton aria-label={t('clearSearch')} onClick={() => onChange('')}>
            <X size={14} aria-hidden="true" />
          </IconButton>
        ) : undefined
      }
      onValueChange={onChange}
    />
  );
}

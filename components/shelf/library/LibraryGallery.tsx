import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import type { LibraryFile } from '@/types/library';
import { MotionGrid } from '@/components/ui/MotionGrid';
import { SelectCheckbox } from '@/components/ui/SelectCheckbox';
import { TextButton } from '@/components/ui/ShelfButtons';
import { LibraryEmptyState } from '../LibraryEmptyState';
import { LiquidHeart } from '../LiquidHeart';
import { MediaCard } from '../MediaCard';

export function LibraryGallery({
  files,
  selected,
  onSelect,
  onOpen,
  onFavorite,
  loading,
  error,
  favorites,
  collectionId,
  sharedOnly,
  filtered,
  search,
  type,
  onReset,
  uploads = true,
}: {
  files: LibraryFile[];
  selected: string[];
  onSelect: (file: LibraryFile, checked: boolean) => void;
  onOpen: (file: LibraryFile) => void;
  onFavorite: (file: LibraryFile) => void;
  loading: boolean;
  error: string;
  favorites: boolean;
  collectionId?: string;
  sharedOnly: boolean;
  filtered: boolean;
  search: string;
  type: string;
  onReset: () => void;
  /** Whether files can be added here, which decides how an empty library is explained. */
  uploads?: boolean;
}) {
  const t = useTranslations('shelf');
  const emptyVariant = filtered
    ? 'search'
    : sharedOnly
      ? 'shared'
      : favorites
        ? 'favorites'
        : collectionId
          ? 'collection'
          : 'library';
  const empty = !loading && !error && !files.length;
  return (
    <MotionGrid
      className="gallery library-gallery"
      aria-busy={loading}
      layoutKey={`${files.map((file) => file.id).join(',')}:${favorites}:${sharedOnly}:${search}:${type}`}
    >
      {files.map((file, index) => (
        <MediaCard
          key={file.id}
          file={file}
          priority={index < 12}
          shared={file.shared}
          selected={selected.includes(file.id)}
          onOpen={() => onOpen(file)}
          controls={
            <>
              <SelectCheckbox
                aria-label={t('selectFile', { name: file.name })}
                checked={selected.includes(file.id)}
                onChange={(event) => onSelect(file, event.target.checked)}
              />
              <button
                className={`favorite ${file.favorite ? 'is-favorite' : ''}`}
                aria-label={t(file.favorite ? 'unfavorite' : 'favorite')}
                aria-pressed={file.favorite}
                onClick={() => onFavorite(file)}
              >
                <LiquidHeart filled={file.favorite} size={16} />
              </button>
            </>
          }
        />
      ))}
      {empty && (
        <LibraryEmptyState
          variant={emptyVariant}
          title={t(`emptyState.${emptyVariant}Title`)}
          description={t(
            !uploads && (emptyVariant === 'library' || emptyVariant === 'collection')
              ? `emptyState.${emptyVariant}HintBrowse`
              : `emptyState.${emptyVariant}Hint`,
            { action: t('organize') },
          )}
        >
          {filtered || sharedOnly ? (
            <TextButton onClick={onReset}>
              {t(filtered ? 'emptyState.reset' : 'emptyState.showAll')}
              <ArrowRight size={16} />
            </TextButton>
          ) : favorites ? (
            <Link href="/" className="text-button">
              {t('backLibrary')}
              <ArrowRight size={16} />
            </Link>
          ) : null}
        </LibraryEmptyState>
      )}
    </MotionGrid>
  );
}

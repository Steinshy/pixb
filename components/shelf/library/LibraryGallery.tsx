import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import type { LibraryFile } from '@/types/library';
import { MotionGrid } from '@/components/ui/MotionGrid';
import { TextButton } from '@/components/ui/ShelfButtons';
import { monthLabel, monthOf } from '@/lib/utils/months';
import { LibraryEmptyState } from '../LibraryEmptyState';
import { LibraryTile, type TileActions } from './LibraryTile';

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
  moving = null,
  months = true,
  uploads = true,
  children,
}: TileActions & {
  files: LibraryFile[];
  selected: string[];
  loading: boolean;
  error: string;
  favorites: boolean;
  collectionId?: string;
  sharedOnly: boolean;
  filtered: boolean;
  search: string;
  type: string;
  onReset: () => void;
  /** Files waiting for their new place: opening another file then puts them before it. */
  moving?: string[] | null;
  /** Whether months head the files, which only fits an order by date. */
  months?: boolean;
  /** Whether files can be added here, which decides how an empty library is explained. */
  uploads?: boolean;
  /** What works on the grid itself, such as dragging its tiles. */
  children?: ReactNode;
}) {
  const t = useTranslations('shelf');
  const locale = useLocale();
  const chosen = new Set(moving ?? selected);
  // Tiles keep the same handlers for good, so new ones here never redraw them all.
  const latest = useRef<TileActions>({ onSelect, onOpen, onFavorite });
  useLayoutEffect(() => {
    latest.current = { onSelect, onOpen, onFavorite };
  });
  const [actions] = useState<TileActions>(() => ({
    onSelect: (file, checked) => latest.current.onSelect(file, checked),
    onOpen: (file) => latest.current.onOpen(file),
    onFavorite: (file) => latest.current.onFavorite(file),
  }));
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
      layoutKey={`${files.map((file) => file.id).join(',')}:${favorites}:${sharedOnly}:${search}:${type}:${months}`}
    >
      {files.map((file, index) => {
        const month = monthOf(file.timelineAt);
        const previous = files[index - 1];
        return (
          <Fragment key={file.id}>
            {months && (!previous || monthOf(previous.timelineAt) !== month) && (
              <h2 className="library-month" data-motion-key={month}>
                {monthLabel(month, locale)}
              </h2>
            )}
            <LibraryTile
              file={file}
              priority={index < 12}
              selected={chosen.has(file.id)}
              placing={moving !== null}
              {...actions}
            />
          </Fragment>
        );
      })}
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
      {children}
    </MotionGrid>
  );
}

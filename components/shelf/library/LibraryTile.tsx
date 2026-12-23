import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { SelectCheckbox } from '@/components/ui/SelectCheckbox';
import type { LibraryFile } from '@/types/library';
import { LiquidHeart } from '../LiquidHeart';
import { MediaCard } from '../MediaCard';

export type TileActions = {
  onSelect: (file: LibraryFile, checked: boolean) => void;
  onOpen: (file: LibraryFile) => void;
  onFavorite: (file: LibraryFile) => void;
};

/** One file of the library. Memoized: with thousands loaded, a change redraws only its own tile. */
export const LibraryTile = memo(function LibraryTile({
  file,
  priority,
  selected,
  onSelect,
  onOpen,
  onFavorite,
}: TileActions & { file: LibraryFile; priority: boolean; selected: boolean }) {
  const t = useTranslations('shelf');
  return (
    <MediaCard
      file={file}
      priority={priority}
      shared={file.shared}
      selected={selected}
      textMatch={file.textMatch}
      onOpen={() => onOpen(file)}
      controls={
        <>
          <SelectCheckbox
            aria-label={t('selectFile', { name: file.name })}
            checked={selected}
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
  );
});

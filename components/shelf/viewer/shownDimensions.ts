import type { MediaDisplayFile } from '@/types/library';
import type { MediaDimensions } from './imageTypes';

/**
 * The size to tell people: the file's own. `loaded` is the size of what the browser shows, which
 * only says something about the file when that is the original and not a smaller preview of it.
 */
export function shownDimensions(
  {
    dimensions,
    links,
  }: Pick<MediaDisplayFile, 'dimensions'> & { links: { preview: string | null } },
  loaded: MediaDimensions | null,
): MediaDimensions | null {
  return dimensions ?? (links.preview ? null : loaded);
}

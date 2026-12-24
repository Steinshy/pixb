import { COLLECTION_NAME_MAX_LENGTH } from '@/lib/config/library';

/** An album's name as a collection can have it: no slashes or control characters, and not too long. */
export const collectionName = (title: string) =>
  title
    .replace(/[/\\]/g, '-')
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, COLLECTION_NAME_MAX_LENGTH)
    .trim();

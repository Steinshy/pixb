import { COLLECTION_NAME_MAX_LENGTH } from '@/lib/config/library';
import { cutText } from '@/lib/utils/cutText';

/** An album's name as a collection can have it: no slashes or control characters, and not too long. */
export const collectionName = (title: string) =>
  cutText(
    title
      .replace(/[/\\]/g, '-')
      .replace(/\p{Cc}+/gu, ' ')
      .trim(),
    COLLECTION_NAME_MAX_LENGTH,
  ).trim();

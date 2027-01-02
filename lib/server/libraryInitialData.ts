import { cache } from 'react';
import { cookies } from 'next/headers';
import { getPageAuth } from '@/lib/server/pageAuth';
import { collectionSummary, libraryId, listCollections, listLibrary } from '@/lib/server/library';
import { withTextStarts } from '@/lib/server/medias/textStarts';
import { orderCookie, rememberedOrder } from '@/lib/utils/libraryOrder';
import type { InitialLibraryData } from '@/types/library';

// Resolve each page from its own authenticated request. Never share a cached
// user's library across requests. If loading fails, retain the client's existing
// inline error/retry flow instead of replacing the page with a different design.
async function forCurrentUser<T>(load: (userId: bigint) => Promise<T>) {
  try {
    const auth = await getPageAuth();
    if (!auth?.user || !auth.session) return undefined;
    return await load(auth.user.id);
  } catch {
    return undefined;
  }
}

const initialLibrary = cache((favorites: boolean, collectionId: string | undefined) =>
  forCurrentUser(async (userId) => {
    const order = collectionId
      ? null
      : rememberedOrder(favorites, (await cookies()).get(orderCookie(favorites))?.value);
    const params = new URLSearchParams({
      ...(order ? { order } : {}),
      ...(favorites ? { favorite: 'true' } : {}),
      ...(collectionId ? { collection: collectionId } : {}),
    });
    // Only a collection's own page needs a collection; the full list is paged on demand.
    const [page, collection] = await Promise.all([
      listLibrary(userId, params),
      collectionId
        ? collectionSummary(userId, libraryId(collectionId, 'collectionNotFound'))
        : undefined,
    ]);
    const files = await withTextStarts(userId, page.files);
    return {
      page: { ...page, files },
      ...(order ? { order } : {}),
      ...(collection ? { collection } : {}),
    };
  }),
);

export function getInitialLibraryData({
  favorites = false,
  collectionId,
}: { favorites?: boolean; collectionId?: string } = {}): Promise<InitialLibraryData | undefined> {
  return initialLibrary(favorites, collectionId);
}

export const getInitialCollections = cache(() =>
  forCurrentUser((userId) => listCollections(userId)),
);

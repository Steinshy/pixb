import { downloadFiles } from '@/lib/server/downloads/files';
import { libraryAuth, libraryId, ownedCollection } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';

export const GET = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request);
  const collection = await ownedCollection(
    user.id,
    libraryId((await context.params).id, 'collectionNotFound'),
  );
  return downloadFiles(
    request,
    { user_id: user.id, collections: { some: { collection_id: collection.id } } },
    collection.name,
  );
});
export const HEAD = GET;

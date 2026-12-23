import {
  collectionUnlockTokenFromRequest,
  getCollectionDownload,
} from '@/lib/server/collectionShares';
import { downloadFiles } from '@/lib/server/downloads/files';
import { LibraryError } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';

export const GET = libraryRoute(async (request, context) => {
  const { uid } = await context.params;
  const share = await getCollectionDownload(uid, collectionUnlockTokenFromRequest(request, uid));
  if (!share) throw new LibraryError('notFound', 404);
  return downloadFiles(
    request,
    { user_id: share.userId, collections: { some: { collection_id: share.collectionId } } },
    share.name,
  );
});
export const HEAD = GET;

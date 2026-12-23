import { collectionUnlockCookieName, unlockCollection } from '@/lib/server/collectionShares';
import { unlockResponse } from '@/lib/server/unlockRoute';

export async function POST(
  request: Request,
  context: { params: Promise<{ uid: string }> },
): Promise<Response> {
  const { uid } = await context.params;
  return unlockResponse(request, {
    limit: `collection-unlock:${uid}`,
    cookie: collectionUnlockCookieName(uid),
    path: `/c/${encodeURIComponent(uid)}`,
    unlock: (password) => unlockCollection(uid, password),
  });
}

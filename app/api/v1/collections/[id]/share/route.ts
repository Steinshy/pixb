import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { getAppUrl } from '@/lib/server/appUrl';
import { collectionSummary, libraryAuth, libraryId, LibraryError } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';
import {
  createCollectionShare,
  revokeCollectionShare,
  updateCollectionShare,
} from '@/lib/server/collectionShares';

const response = async (request: Request, userId: bigint, collectionId: bigint) => {
  const collection = await collectionSummary(userId, collectionId);
  const shareUrl = collection.shareUrl ? `${await getAppUrl(request)}${collection.shareUrl}` : null;
  return NextResponse.json({ collection, shareUrl });
};

export const POST = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'write');
  const id = libraryId((await context.params).id, 'collectionNotFound');
  await createCollectionShare(user.id, id);
  return response(request, user.id, id);
});

export const PATCH = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'write');
  const id = libraryId((await context.params).id, 'collectionNotFound');
  const body = await parseJsonBody(request);
  if (!body) throw new LibraryError('invalidInput', 422);
  await updateCollectionShare(user.id, id, body);
  return response(request, user.id, id);
});

export const DELETE = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'write');
  const id = libraryId((await context.params).id, 'collectionNotFound');
  await revokeCollectionShare(user.id, id);
  return response(request, user.id, id);
});

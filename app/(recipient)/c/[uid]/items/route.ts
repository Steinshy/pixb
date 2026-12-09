import { NextResponse } from 'next/server';
import {
  collectionUnlockTokenFromRequest,
  getPublicCollectionAccess,
} from '@/lib/server/collectionShares';

export async function GET(
  request: Request,
  context: { params: Promise<{ uid: string }> },
): Promise<Response> {
  const cursor = new URL(request.url).searchParams.get('cursor');
  const uid = (await context.params).uid;
  const access = await getPublicCollectionAccess(
    uid,
    cursor,
    collectionUnlockTokenFromRequest(request, uid),
  );
  if (!access) return new Response(null, { status: 404 });
  if (access.state === 'passwordRequired')
    return NextResponse.json({ state: access.state }, { status: 401 });
  if (access.state === 'expired')
    return NextResponse.json({ state: access.state }, { status: 410 });
  const collection = access.collection;
  return NextResponse.json(
    {
      files: collection.files,
      count: collection.count,
      nextCursor: collection.nextCursor,
      hasMore: collection.hasMore,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

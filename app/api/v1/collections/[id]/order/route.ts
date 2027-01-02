import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { moveInCollection, resetCollectionOrder } from '@/lib/server/collectionOrder';
import { libraryAuth, libraryId } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';

/** Moves files to another place in the collection. */
export const POST = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'write');
  const id = libraryId((await context.params).id, 'collectionNotFound');
  await moveInCollection(user.id, id, await parseJsonBody(request));
  return NextResponse.json({});
});

/** Goes back to date order. */
export const DELETE = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'write');
  await resetCollectionOrder(user.id, libraryId((await context.params).id, 'collectionNotFound'));
  return NextResponse.json({});
});

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import {
  collectionSummary,
  libraryAuth,
  libraryName,
  listCollections,
  LibraryError,
} from '@/lib/server/library';
import { parseJsonBody } from '@/lib/server/api';
import { libraryRoute } from '@/lib/server/libraryRoute';
import { COLLECTION_NAME_MAX_LENGTH } from '@/lib/config/library';
export const GET = libraryRoute(async (request) =>
  NextResponse.json(
    await listCollections((await libraryAuth(request)).id, new URL(request.url).searchParams),
  ),
);
export const POST = libraryRoute(async (request) => {
  const user = await libraryAuth(request, 'write');
  const body = await parseJsonBody(request);
  if (!body) throw new LibraryError('invalidInput', 422);
  const result = await prisma.collection.create({
    data: { user_id: user.id, name: libraryName(body.name, COLLECTION_NAME_MAX_LENGTH) },
  });
  return NextResponse.json(
    { collection: await collectionSummary(user.id, result.id) },
    { status: 201 },
  );
});

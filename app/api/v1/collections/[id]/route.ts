import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import {
  collectionCoverId,
  collectionSummary,
  libraryAuth,
  libraryDescription,
  libraryId,
  libraryName,
  ownedCollection,
  LibraryError,
} from '@/lib/server/library';
import { parseJsonBody } from '@/lib/server/api';
import { libraryRoute } from '@/lib/server/libraryRoute';
import {
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
} from '@/lib/config/library';
export const GET = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request);
  const id = libraryId((await context.params).id, 'collectionNotFound');
  return NextResponse.json({ collection: await collectionSummary(user.id, id) });
});
// Every field is optional: name, description and cover can each change on their own.
export const PATCH = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'write');
  const id = libraryId((await context.params).id, 'collectionNotFound');
  await ownedCollection(user.id, id);
  const body = await parseJsonBody(request);
  if (!body || typeof body !== 'object') throw new LibraryError('invalidInput', 422);
  const has = (key: string) => Object.hasOwn(body, key);
  if (!has('name') && !has('description') && !has('coverMediaId'))
    throw new LibraryError('invalidInput', 422);
  const data = {
    ...(has('name') ? { name: libraryName(body.name, COLLECTION_NAME_MAX_LENGTH) } : {}),
    ...(has('description')
      ? { description: libraryDescription(body.description, COLLECTION_DESCRIPTION_MAX_LENGTH) }
      : {}),
  };
  await prisma.$transaction(async (tx) => {
    // Membership changes take the same lock, so the cover cannot leave between check and save.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;
    await tx.collection.update({
      where: { id },
      data: {
        ...data,
        ...(has('coverMediaId')
          ? { cover_media_id: await collectionCoverId(user.id, id, body.coverMediaId, tx) }
          : {}),
      },
    });
  });
  return NextResponse.json({ collection: await collectionSummary(user.id, id) });
});
export const DELETE = libraryRoute(async (request, context) => {
  const user = await libraryAuth(request, 'delete');
  const id = libraryId((await context.params).id, 'collectionNotFound');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;
    const result = await tx.collection.deleteMany({ where: { id, user_id: user.id } });
    if (!result.count) throw new LibraryError('collectionNotFound', 404);
  });
  return NextResponse.json({});
});

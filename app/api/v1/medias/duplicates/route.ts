import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { findDuplicates } from '@/lib/server/duplicates';
import { libraryAuth } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';

/** Tells which files about to be added are already in the library. */
export const POST = libraryRoute(async (request) => {
  const user = await libraryAuth(request);
  const body = await parseJsonBody(request);
  return NextResponse.json({ matches: await findDuplicates(user.id, body?.files) });
});

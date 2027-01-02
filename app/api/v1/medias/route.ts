import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { libraryAuth, listLibrary } from '@/lib/server/library';
import { deleteFiles } from '@/lib/server/deletedFiles';
import { updateFiles } from '@/lib/server/fileChanges';
import { libraryRoute } from '@/lib/server/libraryRoute';
export const GET = libraryRoute(async (request) =>
  NextResponse.json(
    await listLibrary((await libraryAuth(request)).id, new URL(request.url).searchParams),
  ),
);

/** Changes several files the same way. */
export const PATCH = libraryRoute(async (request) => {
  const user = await libraryAuth(request, 'write');
  const body = await parseJsonBody(request);
  return NextResponse.json({ count: await updateFiles(user.id, body) });
});

/** Deletes several files. Each can be restored for 30 days, like a file deleted on its own. */
export const DELETE = libraryRoute(async (request) => {
  const user = await libraryAuth(request, 'delete');
  const body = await parseJsonBody(request);
  return NextResponse.json({ count: await deleteFiles(user.id, body?.ids) });
});

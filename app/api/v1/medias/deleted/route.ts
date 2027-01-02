import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { deleteFilesForGood, restoreFiles } from '@/lib/server/deletedFiles';
import { libraryAuth } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';

const change = (apply: (userId: bigint, ids: unknown) => Promise<number>) =>
  libraryRoute(async (request) => {
    const user = await libraryAuth(request, 'delete');
    const body = await parseJsonBody(request);
    return NextResponse.json({ count: await apply(user.id, body?.ids) });
  });
/** Restores deleted files. */
export const POST = change(restoreFiles);
/** Deletes them now instead of after their 30 days. */
export const DELETE = change(deleteFilesForGood);

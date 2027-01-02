import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { updateFileSharing } from '@/lib/server/fileShares';
import { libraryAuth, libraryId, LibraryError, setFileSharing } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';
import { getAppUrl } from '@/lib/server/appUrl';
import type { LibraryFile } from '@/types/library';
const change = (apply: (userId: bigint, id: bigint, request: Request) => Promise<LibraryFile>) =>
  libraryRoute(async (request, context) => {
    const user = await libraryAuth(request, 'write');
    const file = await apply(user.id, libraryId((await context.params).id), request);
    const base = await getAppUrl(request);
    return NextResponse.json({
      file,
      shareUrl: `${base}${file.links.share}`,
      rawUrl: `${base}${file.links.original}`,
    });
  });
export const POST = change((userId, id) => setFileSharing(userId, id, true));
export const PATCH = change(async (userId, id, request) => {
  const body = await parseJsonBody(request);
  if (!body) throw new LibraryError('invalidInput', 422);
  return updateFileSharing(userId, id, body);
});
export const DELETE = change((userId, id) => setFileSharing(userId, id, false));

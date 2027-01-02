import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
import { downloadFiles } from '@/lib/server/downloads/files';
import { createDownloadTicket, findDownloadTicket } from '@/lib/server/downloads/tickets';
import { LibraryError, libraryAuth, libraryId, libraryName } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';

const MAX_FILES = 10_000;

export const POST = libraryRoute(async (request) => {
  const user = await libraryAuth(request);
  const body = await parseJsonBody(request);
  const ids: unknown = body?.ids;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > MAX_FILES ||
    ids.some((id) => typeof id !== 'string')
  )
    throw new LibraryError('invalidInput', 422, { ids: ['must list 1 to 10000 file IDs'] });
  const ticket = createDownloadTicket({
    userId: user.id,
    ids: [...new Set(ids.map((id: string) => libraryId(id)))],
    name: body.name === undefined ? 'PixB' : libraryName(body.name),
  });
  return NextResponse.json({ url: `/api/v1/medias/download?ticket=${ticket}` });
});

export const GET = libraryRoute(async (request) => {
  const user = await libraryAuth(request);
  const ticket = findDownloadTicket(user.id, new URL(request.url).searchParams.get('ticket'));
  if (!ticket) throw new LibraryError('notFound', 404);
  return downloadFiles(
    request,
    { user_id: user.id, id: { in: ticket.ids } },
    ticket.name,
    ticket.ids.length,
  );
});
export const HEAD = GET;

import { fileUnlockCookieName, unlockFile } from '@/lib/server/fileShares';
import { mediaUidFromPath } from '@/lib/server/medias/urls';
import { unlockResponse } from '@/lib/server/unlockRoute';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const uid = mediaUidFromPath((await context.params).id) ?? '';
  return unlockResponse(request, {
    limit: `file-unlock:${uid}`,
    cookie: fileUnlockCookieName(uid),
    // The file's own addresses (/raw, /dl, /thumb, …) don't share a folder with its page.
    path: '/',
    unlock: (password) => unlockFile(uid, password),
  });
}

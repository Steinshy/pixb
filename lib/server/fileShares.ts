import type { Media } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { shareLinksOpen } from '@/lib/server/demo';
import { LibraryError, libraryFile } from '@/lib/server/library';
import { FILE_DETAILS } from '@/lib/server/serializers/library';
import { mediaUidFromPath } from '@/lib/server/medias/urls';
import { parseShareSettings } from '@/lib/server/shareSettings';
import { cookieFromRequest, gateState, unlockShare } from '@/lib/server/shareUnlock';

type SharedMedia = Pick<Media, 'uid' | 'is_shared' | 'share_password_digest' | 'share_expires_at'>;

export const fileUnlockCookieName = (uid: string) => `pixb_file_unlock_${uid}`;

const gateOf = (media: SharedMedia) => ({
  uid: media.uid,
  password_digest: media.share_password_digest,
  expires_at: media.share_expires_at,
});
const findShared = (uid: string) =>
  prisma.media.findFirst({
    where: { uid, is_shared: true, deleted_at: null },
    include: FILE_DETAILS,
  });

/** Whether this visitor may open a shared file's own addresses (`/raw`, `/dl`, …). */
export function fileLinkOpen(media: SharedMedia, request?: Request): boolean {
  return (
    media.is_shared &&
    gateState(gateOf(media), cookieFromRequest(request, fileUnlockCookieName(media.uid))) === 'open'
  );
}

/** What the page of a shared file shows; null when there is no such link. */
export async function sharedFileAccess(
  uid: string,
  unlockToken?: string | null,
): Promise<
  | { state: 'available'; media: NonNullable<Awaited<ReturnType<typeof findShared>>> }
  | { state: 'expired' | 'passwordRequired' }
  | null
> {
  const media = await findShared(uid);
  if (!media) return null;
  const state = gateState(gateOf(media), unlockToken);
  return state === 'open' ? { state: 'available', media } : { state };
}

export function unlockFile(id: string, password: unknown) {
  return unlockShare(password, async () => {
    const uid = mediaUidFromPath(id);
    if (!uid || !(await shareLinksOpen())) return null;
    const media = await findShared(uid);
    return media && gateOf(media);
  });
}

/** Changes the password or expiry of a file's link; the link itself stays the same. */
export async function updateFileSharing(
  userId: bigint,
  id: bigint,
  input: { expiresAt?: unknown; password?: unknown },
) {
  const { expiresAt, passwordDigest } = await parseShareSettings(input);
  if (expiresAt === undefined && passwordDigest === undefined)
    throw new LibraryError('invalidInput', 422);
  return prisma.$transaction(async (tx) => {
    // In turn with stopping and starting to share, which reset both.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const shared = await tx.media.findFirst({
      where: { id, user_id: userId, is_shared: true, deleted_at: null },
      select: { id: true },
    });
    if (!shared) throw new LibraryError('notFound', 404);
    return libraryFile(
      await tx.media.update({
        where: { id },
        data: { share_expires_at: expiresAt, share_password_digest: passwordDigest },
        include: FILE_DETAILS,
      }),
    );
  });
}

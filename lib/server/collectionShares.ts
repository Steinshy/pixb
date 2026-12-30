import crypto from 'node:crypto';
import type { Media, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { shareLinksOpen } from '@/lib/server/demo';
import { COLLECTION_ORDER, IMAGE_MEDIA_WHERE, LibraryError } from '@/lib/server/library';
import {
  FILE_DETAILS,
  fileKind,
  fullSize,
  hasBrowserPreview,
  hasThumbnail,
  mediaDimensions,
} from '@/lib/server/serializers/library';
import { mediaUrlExtension } from '@/lib/server/medias/urls';
import { parseShareSettings } from '@/lib/server/shareSettings';
import {
  cookieFromRequest,
  createUnlockToken,
  gateState,
  unlockShare,
  type ShareGate,
  type UnlockResult,
} from '@/lib/server/shareUnlock';
import type { PublicCollection, PublicCollectionFile } from '@/types/library';

export const PUBLIC_COLLECTION_PAGE_SIZE = 30;
export const COLLECTION_UNLOCK_COOKIE_PREFIX = 'pixb_collection_unlock_';

export type PublicCollectionAccess =
  | { state: 'available'; collection: PublicCollection }
  | { state: 'passwordRequired' }
  | { state: 'expired' };

export function collectionUnlockCookieName(uid: string): string {
  return `${COLLECTION_UNLOCK_COOKIE_PREFIX}${uid}`;
}

export const collectionUnlockTokenFromRequest = (request: Request, uid: string) =>
  cookieFromRequest(request, collectionUnlockCookieName(uid));

export const createCollectionUnlockToken = createUnlockToken;

// Visitors see the owner's order (COLLECTION_ORDER). The cursor is the last file shown; it has a
// position only when the owner placed that file.
type PublicCollectionCursor = { timelineAt: Date; mediaId: bigint; position: number | null };

function encodeCursor(cursor: PublicCollectionCursor): string {
  const { timelineAt, mediaId, position } = cursor;
  return Buffer.from(
    JSON.stringify([
      timelineAt.getTime(),
      mediaId.toString(),
      ...(position === null ? [] : [position]),
    ]),
  ).toString('base64url');
}

function decodeCursor(input: string | null | undefined): PublicCollectionCursor | null | undefined {
  if (input === null || input === undefined || input === '') return null;
  if (input.length > 160 || !/^[A-Za-z0-9_-]+$/.test(input)) return undefined;
  try {
    const value: unknown = JSON.parse(Buffer.from(input, 'base64url').toString('utf8'));
    if (
      !Array.isArray(value) ||
      value.length < 2 ||
      value.length > 3 ||
      typeof value[0] !== 'number' ||
      !Number.isSafeInteger(value[0]) ||
      value[0] < 0 ||
      typeof value[1] !== 'string' ||
      !/^\d+$/.test(value[1]) ||
      // A position is a database integer; anything larger could not be compared with one.
      (value.length === 3 && (!Number.isInteger(value[2]) || Math.abs(value[2]) > 2_147_483_647))
    )
      return undefined;
    return {
      timelineAt: new Date(value[0]),
      mediaId: BigInt(value[1]),
      position: value.length === 3 ? value[2] : null,
    };
  } catch {
    return undefined;
  }
}

/** The files that come after the cursor. */
function afterCursor(cursor: PublicCollectionCursor): Prisma.CollectionMediaWhereInput {
  const { timelineAt, mediaId, position } = cursor;
  if (position !== null) return { OR: [{ position: { gt: position } }, { position: null }] };
  return {
    position: null,
    OR: [
      { media: { timeline_at: { lt: timelineAt } } },
      { media: { timeline_at: timelineAt }, media_id: { lt: mediaId } },
    ],
  };
}

type ShareClient = Pick<Prisma.TransactionClient, 'collectionShare'>;

async function generateShareUid(client: ShareClient): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const uid = crypto.randomBytes(16).toString('base64url');
    if (!(await client.collectionShare.findUnique({ where: { uid }, select: { id: true } })))
      return uid;
  }
  throw new Error('Could not generate a collection share identifier');
}

export async function createCollectionShare(userId: bigint, collectionId: bigint) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const collection = await tx.collection.findFirst({
      where: { id: collectionId, user_id: userId },
      include: { share: true },
    });
    if (!collection) throw new LibraryError('collectionNotFound', 404);
    if (collection.share) return collection.share;
    return tx.collectionShare.create({
      data: {
        uid: await generateShareUid(tx),
        collection_id: collectionId,
        user_id: userId,
      },
    });
  });
}

export async function updateCollectionShare(
  userId: bigint,
  collectionId: bigint,
  input: {
    allowDownload?: unknown;
    expiresAt?: unknown;
    password?: unknown;
  },
) {
  const hasDownloads = Object.hasOwn(input, 'allowDownload');
  if (hasDownloads && typeof input.allowDownload !== 'boolean')
    throw new LibraryError('invalidInput', 422);
  const { expiresAt, passwordDigest } = await parseShareSettings(input);
  if (!hasDownloads && expiresAt === undefined && passwordDigest === undefined)
    throw new LibraryError('invalidInput', 422);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const collection = await tx.collection.findFirst({
      where: { id: collectionId, user_id: userId },
      include: { share: true },
    });
    if (!collection) throw new LibraryError('collectionNotFound', 404);
    if (!collection.share) throw new LibraryError('collectionNotShared', 404);
    return tx.collectionShare.update({
      where: { collection_id: collectionId },
      data: {
        ...(hasDownloads ? { allow_download: input.allowDownload as boolean } : {}),
        ...(expiresAt === undefined ? {} : { expires_at: expiresAt }),
        ...(passwordDigest === undefined ? {} : { password_digest: passwordDigest }),
      },
    });
  });
}

export async function revokeCollectionShare(userId: bigint, collectionId: bigint): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const collection = await tx.collection.findFirst({
      where: { id: collectionId, user_id: userId },
      select: { id: true },
    });
    if (!collection) throw new LibraryError('collectionNotFound', 404);
    await tx.collectionShare.deleteMany({
      where: { collection_id: collectionId, user_id: userId },
    });
  });
}

type SharedFile = Media & { live_clip?: { size: bigint } | null };
function publicFile(
  media: SharedFile,
  shareUid: string,
  allowDownload: boolean,
): PublicCollectionFile {
  const kind = fileKind(media.mime_type);
  const encodedShare = encodeURIComponent(shareUid);
  const encodedUid = encodeURIComponent(media.uid);
  const filename = `${encodedUid}${mediaUrlExtension(media.filename, media.mime_type)}`;
  const base = `/c/${encodedShare}`;
  return {
    id: media.id.toString(),
    name: media.filename,
    mime: media.mime_type,
    size: fullSize(media).toString(),
    createdAt: media.created_at.toISOString(),
    kind,
    dimensions: mediaDimensions(media),
    links: {
      original: `${base}/raw/${filename}`,
      download: allowDownload ? `${base}/dl/${filename}` : null,
      thumbnail: hasThumbnail(media.mime_type) ? `${base}/thumb/${encodedUid}` : null,
      poster: kind === 'video' ? `${base}/cover/${encodedUid}` : null,
      preview: hasBrowserPreview(media.mime_type) ? `${base}/preview/${encodedUid}` : null,
      live: media.live_clip ? `${base}/live/${encodedUid}` : null,
    },
  };
}

// The owner's chosen cover, if it is still a picture or video of this collection.
async function chosenCover(collectionId: bigint, mediaId: bigint | null): Promise<Media | null> {
  if (!mediaId) return null;
  const member = await prisma.collectionMedia.findUnique({
    where: { collection_id_media_id: { collection_id: collectionId, media_id: mediaId } },
    include: { media: true },
  });
  if (member?.media.deleted_at) return null;
  const kind = member && fileKind(member.media.mime_type);
  return kind === 'image' || kind === 'video' ? member!.media : null;
}

// Without a chosen cover, a pasted link still embeds real media: the first picture, else the
// first video, in the same order the owner and visitors see.
async function firstVisual(collectionId: bigint): Promise<Media | null> {
  const first = async (kind: Prisma.MediaWhereInput) =>
    (
      await prisma.collectionMedia.findFirst({
        where: { collection_id: collectionId, media: { deleted_at: null, ...kind } },
        orderBy: COLLECTION_ORDER,
        select: { media: true },
      })
    )?.media ?? null;
  return (await first(IMAGE_MEDIA_WHERE)) ?? first({ mime_type: { startsWith: 'video/' } });
}

// The banner shows a picture: the image itself (its preview if browsers can't show it), or a
// video's poster frame.
function coverImage(file: PublicCollectionFile): string | null {
  return file.kind === 'video' ? file.links.poster : (file.links.preview ?? file.links.original);
}

async function findCollectionShareGate(uid: string): Promise<ShareGate | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(uid) || !(await shareLinksOpen())) return null;
  return prisma.collectionShare.findUnique({
    where: { uid },
    select: { uid: true, password_digest: true, expires_at: true },
  });
}

export async function getPublicCollectionAccess(
  uid: string,
  cursorInput?: string | null,
  unlockToken?: string | null,
): Promise<PublicCollectionAccess | null> {
  const cursor = decodeCursor(cursorInput);
  if (!/^[A-Za-z0-9_-]{22}$/.test(uid) || cursor === undefined) return null;
  const gate = await findCollectionShareGate(uid);
  if (!gate) return null;
  const before = gateState(gate, unlockToken);
  if (before !== 'open') return { state: before };
  const share = await prisma.collectionShare.findUnique({
    where: { uid },
    include: {
      collection: {
        include: {
          _count: { select: { medias: { where: { media: { deleted_at: null } } } } },
          medias: {
            where: {
              media: { deleted_at: null },
              ...(cursor && afterCursor(cursor)),
            },
            orderBy: COLLECTION_ORDER,
            take: PUBLIC_COLLECTION_PAGE_SIZE + 1,
            include: { media: { include: { live_clip: FILE_DETAILS.live_clip } } },
          },
        },
      },
    },
  });
  if (!share) return null;
  // Checked again: the owner may have changed it meanwhile.
  const now = gateState(share, unlockToken);
  if (now !== 'open') return { state: now };
  const count = share.collection._count.medias;
  const hasMore = share.collection.medias.length > PUBLIC_COLLECTION_PAGE_SIZE;
  const medias = share.collection.medias.slice(0, PUBLIC_COLLECTION_PAGE_SIZE);
  const last = medias.at(-1);
  const cover = await chosenCover(share.collection_id, share.collection.cover_media_id);
  const preview = cover ?? (await firstVisual(share.collection_id));
  return {
    state: 'available',
    collection: {
      uid: share.uid,
      name: share.collection.name,
      description: share.collection.description,
      count,
      files: medias.map(({ media }) => publicFile(media, share.uid, share.allow_download)),
      nextCursor:
        hasMore && last
          ? encodeCursor({
              timelineAt: last.media.timeline_at,
              mediaId: last.media_id,
              position: last.position,
            })
          : null,
      hasMore,
      allowDownload: share.allow_download,
      cover: cover && coverImage(publicFile(cover, share.uid, false)),
      preview: preview && publicFile(preview, share.uid, share.allow_download),
    },
  };
}

/** The collection behind a link whose files this visitor may download now, else null. */
export async function getCollectionDownload(
  uid: string,
  unlockToken?: string | null,
): Promise<{ collectionId: bigint; userId: bigint; name: string } | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(uid) || !(await shareLinksOpen())) return null;
  const share = await prisma.collectionShare.findUnique({
    where: { uid },
    include: { collection: { select: { name: true } } },
  });
  if (!share?.allow_download || gateState(share, unlockToken) !== 'open') return null;
  return {
    collectionId: share.collection_id,
    userId: share.user_id,
    name: share.collection.name,
  };
}

export async function getPublicCollection(
  uid: string,
  cursorInput?: string | null,
  unlockToken?: string | null,
): Promise<PublicCollection | null> {
  const access = await getPublicCollectionAccess(uid, cursorInput, unlockToken);
  return access?.state === 'available' ? access.collection : null;
}

export function unlockCollection(uid: string, password: unknown): Promise<UnlockResult> {
  return unlockShare(password, () => findCollectionShareGate(uid));
}

export async function canAccessCollectionMedia(
  shareUid: string,
  media: Pick<Media, 'id' | 'user_id'>,
  download: boolean,
  unlockToken?: string | null,
): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(shareUid) || !(await shareLinksOpen())) return false;
  const share = await prisma.collectionShare.findFirst({
    where: {
      uid: shareUid,
      user_id: media.user_id,
      ...(download ? { allow_download: true } : {}),
      collection: {
        medias: { some: { media_id: media.id, user_id: media.user_id } },
      },
    },
    select: { uid: true, password_digest: true, expires_at: true },
  });
  return Boolean(share && gateState(share, unlockToken) === 'open');
}

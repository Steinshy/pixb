import crypto from 'node:crypto';
import type { Media, Prisma } from '@prisma/client';
import { hashPassword, verifyPassword } from '@/lib/server/passwords';
import { prisma } from '@/lib/db/prisma';
import { shareLinksOpen } from '@/lib/server/demo';
import { IMAGE_MEDIA_WHERE, LibraryError } from '@/lib/server/library';
import {
  fileKind,
  hasBrowserPreview,
  hasThumbnail,
  mediaDimensions,
} from '@/lib/server/serializers/library';
import { mediaUrlExtension } from '@/lib/server/medias/urls';
import type { PublicCollection, PublicCollectionFile } from '@/types/library';

export const PUBLIC_COLLECTION_PAGE_SIZE = 30;
export const COLLECTION_UNLOCK_COOKIE_PREFIX = 'pixb_collection_unlock_';
const COLLECTION_UNLOCK_TOKEN_VERSION = 'v2';
const COLLECTION_PASSWORD_MAX_LENGTH = 128;

export type PublicCollectionAccess =
  | { state: 'available'; collection: PublicCollection }
  | { state: 'passwordRequired' }
  | { state: 'expired' };

export type CollectionUnlockResult =
  | { state: 'unlocked'; token: string; expiresAt: Date }
  | { state: 'invalid' }
  | { state: 'expired' }
  | { state: 'notFound' };

type CollectionShareGate = {
  id: bigint;
  uid: string;
  allow_download: boolean;
  password_digest: string | null;
  expires_at: Date | null;
};

function unlockSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required for collection unlock cookies');
  return secret;
}

export function collectionUnlockCookieName(uid: string): string {
  return `${COLLECTION_UNLOCK_COOKIE_PREFIX}${uid}`;
}

export function collectionUnlockTokenFromRequest(request: Request, uid: string): string | null {
  const name = collectionUnlockCookieName(uid);
  const cookie = request.headers.get('cookie');
  if (!cookie) return null;
  for (const part of cookie.split(';')) {
    const [rawName, ...rawValue] = part.trim().split('=');
    if (rawName !== name) continue;
    try {
      return decodeURIComponent(rawValue.join('='));
    } catch {
      return null;
    }
  }
  return null;
}

// An unlock is bound to the stored password hash. Every new password (even the same one) gets a
// fresh bcrypt salt, so changing or removing it retires earlier unlocks with nothing to remember.
function unlockSignature(uid: string, passwordDigest: string, expiresAtSeconds: number): string {
  return crypto
    .createHmac('sha256', unlockSecret())
    .update(`${COLLECTION_UNLOCK_TOKEN_VERSION}.${uid}.${passwordDigest}.${expiresAtSeconds}`)
    .digest('base64url');
}

export function createCollectionUnlockToken(
  uid: string,
  passwordDigest: string,
  expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
): string {
  const expiresAtSeconds = Math.floor(expiresAt.getTime() / 1000);
  return `${COLLECTION_UNLOCK_TOKEN_VERSION}.${expiresAtSeconds}.${unlockSignature(
    uid,
    passwordDigest,
    expiresAtSeconds,
  )}`;
}

function hasValidCollectionUnlock(
  uid: string,
  passwordDigest: string,
  token?: string | null,
): boolean {
  if (!token) return false;
  const [tokenVersion, rawExpiration, signature, ...rest] = token.split('.');
  if (
    rest.length ||
    tokenVersion !== COLLECTION_UNLOCK_TOKEN_VERSION ||
    !/^\d+$/.test(rawExpiration)
  )
    return false;
  const expiresAtSeconds = Number(rawExpiration);
  if (!Number.isSafeInteger(expiresAtSeconds) || expiresAtSeconds <= Math.floor(Date.now() / 1000))
    return false;
  const expected = unlockSignature(uid, passwordDigest, expiresAtSeconds);
  const actualBuffer = Buffer.from(signature ?? '');
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function isExpired(expiresAt: Date | null, now = new Date()): boolean {
  return Boolean(expiresAt && expiresAt.getTime() <= now.getTime());
}

// Visitors see the owner's order: newest first on the timeline (capture date, else upload),
// media id breaking ties (as in listLibrary).
type PublicCollectionCursor = { timelineAt: Date; mediaId: bigint };

function encodeCursor(cursor: PublicCollectionCursor): string {
  return Buffer.from(
    JSON.stringify([cursor.timelineAt.getTime(), cursor.mediaId.toString()]),
  ).toString('base64url');
}

function decodeCursor(input: string | null | undefined): PublicCollectionCursor | null | undefined {
  if (input === null || input === undefined || input === '') return null;
  if (input.length > 160 || !/^[A-Za-z0-9_-]+$/.test(input)) return undefined;
  try {
    const value: unknown = JSON.parse(Buffer.from(input, 'base64url').toString('utf8'));
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      typeof value[0] !== 'number' ||
      !Number.isSafeInteger(value[0]) ||
      value[0] < 0 ||
      typeof value[1] !== 'string' ||
      !/^\d+$/.test(value[1])
    )
      return undefined;
    return { timelineAt: new Date(value[0]), mediaId: BigInt(value[1]) };
  } catch {
    return undefined;
  }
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
  const hasExpiration = Object.hasOwn(input, 'expiresAt');
  const hasPassword = Object.hasOwn(input, 'password');
  if (!hasDownloads && !hasExpiration && !hasPassword) throw new LibraryError('invalidInput', 422);
  if (hasDownloads && typeof input.allowDownload !== 'boolean')
    throw new LibraryError('invalidInput', 422);
  let expiresAt: Date | null | undefined;
  if (hasExpiration) {
    if (input.expiresAt === null) expiresAt = null;
    else if (typeof input.expiresAt === 'string') {
      expiresAt = new Date(input.expiresAt);
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())
        throw new LibraryError('invalidInput', 422);
    } else throw new LibraryError('invalidInput', 422);
  }
  let passwordDigest: string | null | undefined;
  if (hasPassword) {
    if (input.password === null) passwordDigest = null;
    else if (
      typeof input.password === 'string' &&
      input.password.length > 0 &&
      input.password.length <= COLLECTION_PASSWORD_MAX_LENGTH
    )
      passwordDigest = await hashPassword(input.password, 10);
    else throw new LibraryError('invalidInput', 422);
  }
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
        ...(hasExpiration ? { expires_at: expiresAt } : {}),
        ...(hasPassword ? { password_digest: passwordDigest } : {}),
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

function publicFile(media: Media, shareUid: string, allowDownload: boolean): PublicCollectionFile {
  const kind = fileKind(media.mime_type);
  const encodedShare = encodeURIComponent(shareUid);
  const encodedUid = encodeURIComponent(media.uid);
  const filename = `${encodedUid}${mediaUrlExtension(media.filename, media.mime_type)}`;
  const base = `/c/${encodedShare}`;
  return {
    id: media.id.toString(),
    name: media.filename,
    mime: media.mime_type,
    size: media.size.toString(),
    createdAt: media.created_at.toISOString(),
    kind,
    dimensions: mediaDimensions(media),
    links: {
      original: `${base}/raw/${filename}`,
      download: allowDownload ? `${base}/dl/${filename}` : null,
      thumbnail: hasThumbnail(media.mime_type) ? `${base}/thumb/${encodedUid}` : null,
      poster: kind === 'video' ? `${base}/cover/${encodedUid}` : null,
      preview: hasBrowserPreview(media.mime_type) ? `${base}/preview/${encodedUid}` : null,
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
  const kind = member && fileKind(member.media.mime_type);
  return kind === 'image' || kind === 'video' ? member!.media : null;
}

// Without a chosen cover, a pasted link still embeds real media: the newest picture, else the
// newest video, in the same newest-first order the owner and visitors see.
async function newestVisual(collectionId: bigint): Promise<Media | null> {
  const inCollection = { collections: { some: { collection_id: collectionId } } };
  const newest = [{ timeline_at: 'desc' as const }, { id: 'desc' as const }];
  return (
    (await prisma.media.findFirst({
      where: { ...inCollection, ...IMAGE_MEDIA_WHERE },
      orderBy: newest,
    })) ??
    prisma.media.findFirst({
      where: { ...inCollection, mime_type: { startsWith: 'video/' } },
      orderBy: newest,
    })
  );
}

// The banner shows a picture: the image itself (its preview if browsers can't show it), or a
// video's poster frame.
function coverImage(file: PublicCollectionFile): string | null {
  return file.kind === 'video' ? file.links.poster : (file.links.preview ?? file.links.original);
}

async function findCollectionShareGate(uid: string): Promise<CollectionShareGate | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(uid) || !(await shareLinksOpen())) return null;
  return prisma.collectionShare.findUnique({
    where: { uid },
    select: {
      id: true,
      uid: true,
      allow_download: true,
      password_digest: true,
      expires_at: true,
    },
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
  if (isExpired(gate.expires_at)) return { state: 'expired' };
  if (
    gate.password_digest &&
    !hasValidCollectionUnlock(gate.uid, gate.password_digest, unlockToken)
  )
    return { state: 'passwordRequired' };
  const share = await prisma.collectionShare.findUnique({
    where: { uid },
    include: {
      collection: {
        include: {
          _count: { select: { medias: true } },
          medias: {
            ...(cursor
              ? {
                  where: {
                    OR: [
                      { media: { timeline_at: { lt: cursor.timelineAt } } },
                      {
                        media: { timeline_at: cursor.timelineAt },
                        media_id: { lt: cursor.mediaId },
                      },
                    ],
                  },
                }
              : {}),
            orderBy: [{ media: { timeline_at: 'desc' } }, { media_id: 'desc' }],
            take: PUBLIC_COLLECTION_PAGE_SIZE + 1,
            include: { media: true },
          },
        },
      },
    },
  });
  if (!share) return null;
  if (isExpired(share.expires_at)) return { state: 'expired' };
  if (
    share.password_digest &&
    !hasValidCollectionUnlock(share.uid, share.password_digest, unlockToken)
  )
    return { state: 'passwordRequired' };
  const count = share.collection._count.medias;
  const hasMore = share.collection.medias.length > PUBLIC_COLLECTION_PAGE_SIZE;
  const medias = share.collection.medias.slice(0, PUBLIC_COLLECTION_PAGE_SIZE);
  const last = medias.at(-1);
  const cover = await chosenCover(share.collection_id, share.collection.cover_media_id);
  const preview = cover ?? (await newestVisual(share.collection_id));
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
          ? encodeCursor({ timelineAt: last.media.timeline_at, mediaId: last.media_id })
          : null,
      hasMore,
      allowDownload: share.allow_download,
      cover: cover && coverImage(publicFile(cover, share.uid, false)),
      preview: preview && publicFile(preview, share.uid, share.allow_download),
    },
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

export async function unlockCollection(
  uid: string,
  password: unknown,
): Promise<CollectionUnlockResult> {
  if (
    typeof password !== 'string' ||
    password.length < 1 ||
    password.length > COLLECTION_PASSWORD_MAX_LENGTH
  )
    return { state: 'invalid' };
  const gate = await findCollectionShareGate(uid);
  if (!gate) return { state: 'notFound' };
  if (isExpired(gate.expires_at)) return { state: 'expired' };
  if (!gate.password_digest || !(await verifyPassword(password, gate.password_digest)))
    return { state: 'invalid' };
  const maximum = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const expiresAt = gate.expires_at && gate.expires_at < maximum ? gate.expires_at : maximum;
  return {
    state: 'unlocked',
    token: createCollectionUnlockToken(gate.uid, gate.password_digest, expiresAt),
    expiresAt,
  };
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
    select: {
      id: true,
      uid: true,
      allow_download: true,
      password_digest: true,
      expires_at: true,
    },
  });
  if (!share || isExpired(share.expires_at)) return false;
  return (
    !share.password_digest ||
    hasValidCollectionUnlock(share.uid, share.password_digest, unlockToken)
  );
}

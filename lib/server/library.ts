import { fileKind, libraryFile } from '@/lib/server/serializers/library';
export { libraryFile, fileKind } from '@/lib/server/serializers/library';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import {
  getAuthFromRequest,
  getApiKeyFromRequest,
  apiKeyHasScope,
  type ApiKeyScope,
} from '@/lib/server/auth';
import { demoBrowseOnly } from '@/lib/server/demo';
import { deleteMediaFiles } from '@/lib/server/medias/storage';
import { generateUniqueMediaUid } from '@/lib/server/medias/uid';
import { rebuildUserCache } from '@/lib/server/medias/cache';
import { parseBigInt } from '@/lib/utils/parseBigInt';
import type { CollectionPage, LibraryPage, LibraryCollection } from '@/types/library';

export class LibraryError extends Error {
  constructor(
    public code: string,
    public status = 400,
    // Field errors, in the same shape as other validation responses.
    public items?: Record<string, string[]>,
  ) {
    super(code);
  }
}
export async function libraryAuth(request: Request, scope: ApiKeyScope = 'read') {
  const user = await libraryUser(request, scope);
  if (scope === 'delete' && demoBrowseOnly(user)) throw new LibraryError('forbidden', 403);
  return user;
}
async function libraryUser(request: Request, scope: ApiKeyScope) {
  if (request.headers.has('authorization')) {
    const key = await getApiKeyFromRequest(request);
    if (!key?.user || !key.apiKey) throw new LibraryError('unauthorized', 401);
    if (!apiKeyHasScope(key, scope)) throw new LibraryError('forbidden', 403);
    return key.user;
  }
  const session = await getAuthFromRequest(request);
  if (session?.user && session.session) return session.user;
  const key = await getApiKeyFromRequest(request);
  if (!key?.user || !key.apiKey) throw new LibraryError('unauthorized', 401);
  if (!apiKeyHasScope(key, scope)) throw new LibraryError('forbidden', 403);
  return key.user;
}
export function libraryId(
  raw: string,
  notFoundCode: 'notFound' | 'collectionNotFound' = 'notFound',
): bigint {
  const id = parseBigInt(raw);
  if (!id || id <= 0n) throw new LibraryError(notFoundCode, 404);
  return id;
}
export async function ownedCollection(userId: bigint, id: bigint) {
  const collection = await prisma.collection.findFirst({ where: { id, user_id: userId } });
  if (!collection) throw new LibraryError('collectionNotFound', 404);
  return collection;
}
export async function ownedFile(userId: bigint, id: bigint) {
  const file = await prisma.media.findFirst({
    where: { id, user_id: userId },
    include: { collections: { select: { collection_id: true } } },
  });
  if (!file) throw new LibraryError('notFound', 404);
  return file;
}
export const LIBRARY_PAGE_SIZE = 40;
// Raster images only: an SVG is never treated as a picture (no previews, covers or embeds).
export const IMAGE_MEDIA_WHERE = {
  mime_type: { startsWith: 'image/' },
  NOT: { mime_type: 'image/svg+xml' },
} satisfies Prisma.MediaWhereInput;
function libraryPageNumber(params: URLSearchParams): number {
  const value = Number(params.get('page') || 1);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 100000) : 1;
}
export async function listLibrary(userId: bigint, params: URLSearchParams): Promise<LibraryPage> {
  const page = libraryPageNumber(params);
  const size = LIBRARY_PAGE_SIZE;
  const where: Prisma.MediaWhereInput = { user_id: userId };
  const q = (params.get('q') || '').trim().slice(0, 255);
  if (q) where.filename = { contains: q, mode: 'insensitive' };
  if (params.get('favorite') === 'true') where.is_favorite = true;
  if (params.get('shared') === 'true') where.is_shared = true;
  const collection = params.get('collection');
  if (collection) {
    const id = libraryId(collection, 'collectionNotFound');
    await ownedCollection(userId, id);
    where.collections = { some: { collection_id: id } };
  }
  const kind = params.get('type');
  const image = IMAGE_MEDIA_WHERE;
  const documents = {
    OR: [
      { mime_type: 'application/pdf' },
      { mime_type: { startsWith: 'text/' } },
      { mime_type: { contains: 'officedocument' } },
      { mime_type: { contains: 'msword' } },
      { mime_type: { contains: 'opendocument' } },
    ],
  };
  if (kind === 'image') Object.assign(where, image);
  else if (kind === 'video' || kind === 'audio') where.mime_type = { startsWith: `${kind}/` };
  else if (kind === 'document') Object.assign(where, documents);
  else if (kind === 'other')
    where.NOT = {
      OR: [
        image,
        { mime_type: { startsWith: 'video/' } },
        { mime_type: { startsWith: 'audio/' } },
        documents,
      ],
    };
  const direction = params.get('order') === 'oldest' ? 'asc' : 'desc';
  const [total, files] = await Promise.all([
    prisma.media.count({ where }),
    prisma.media.findMany({
      where,
      // The timeline: when a photo or video was taken, else when the file was uploaded.
      orderBy: [{ timeline_at: direction }, { id: direction }],
      skip: (page - 1) * size,
      take: size,
      include: { collections: { select: { collection_id: true } } },
    }),
  ]);
  return { files: files.map((f) => libraryFile(f)), total, page, hasMore: page * size < total };
}
const collectionInclude = (userId: bigint) =>
  ({
    share: {
      select: {
        uid: true,
        allow_download: true,
        password_digest: true,
        expires_at: true,
      },
    },
    _count: { select: { medias: true } },
    medias: {
      where: { media: { user_id: userId } },
      take: 3,
      // A new upload should not replace the collection's familiar face.
      orderBy: { media_id: 'asc' },
      include: { media: { select: { id: true, uid: true, mime_type: true } } },
    },
  }) satisfies Prisma.CollectionInclude;
type CollectionRow = Prisma.CollectionGetPayload<{ include: ReturnType<typeof collectionInclude> }>;
type PreviewMedia = { id: bigint; uid: string; mime_type: string };
function collectionPreview(media: PreviewMedia) {
  const kind = fileKind(media.mime_type);
  return {
    id: media.id.toString(),
    kind,
    thumbnail:
      kind === 'image' || kind === 'video' ? `/thumb/${encodeURIComponent(media.uid)}` : null,
  };
}
function libraryCollection(c: CollectionRow, coverMedia?: PreviewMedia): LibraryCollection {
  // A chosen cover leads the collage; otherwise the collection keeps its familiar first files.
  const cover = coverMedia ? collectionPreview(coverMedia) : null;
  const previews = [
    ...(cover ? [cover] : []),
    ...c.medias.map(({ media }) => collectionPreview(media)).filter((p) => p.id !== cover?.id),
  ].slice(0, 3);
  return {
    id: c.id.toString(),
    name: c.name,
    description: c.description,
    count: c._count.medias,
    cover: previews.find((preview) => preview.thumbnail)?.thumbnail ?? null,
    previews,
    coverMediaId: c.cover_media_id?.toString() ?? null,
    shared: Boolean(c.share),
    shareUrl: c.share ? `/c/${encodeURIComponent(c.share.uid)}` : null,
    allowDownload: c.share?.allow_download ?? true,
    passwordProtected: Boolean(c.share?.password_digest),
    expiresAt: c.share?.expires_at?.toISOString() ?? null,
  };
}
// One query for every chosen cover on a page of collections.
async function withCovers(userId: bigint, rows: CollectionRow[]): Promise<LibraryCollection[]> {
  const ids = rows.flatMap((row) => (row.cover_media_id ? [row.cover_media_id] : []));
  const covers = ids.length
    ? await prisma.media.findMany({
        where: { id: { in: ids }, user_id: userId },
        select: { id: true, uid: true, mime_type: true },
        take: ids.length,
      })
    : [];
  return rows.map((row) =>
    libraryCollection(
      row,
      covers.find((media) => media.id === row.cover_media_id),
    ),
  );
}
// A cover is an image or video that belongs to the collection; null returns to the automatic one.
export async function collectionCoverId(
  userId: bigint,
  collectionId: bigint,
  input: unknown,
  client: Pick<Prisma.TransactionClient, 'collectionMedia'> = prisma,
): Promise<bigint | null> {
  if (input === null) return null;
  if (typeof input !== 'string') throw new LibraryError('invalidInput', 422);
  const mediaId = parseBigInt(input);
  if (!mediaId || mediaId <= 0n) throw new LibraryError('invalidInput', 422);
  const member = await client.collectionMedia.findFirst({
    where: { collection_id: collectionId, media_id: mediaId, user_id: userId },
    select: { media: { select: { mime_type: true } } },
  });
  const kind = member && fileKind(member.media.mime_type);
  if (kind !== 'image' && kind !== 'video') throw new LibraryError('invalidInput', 422);
  return mediaId;
}
// Collections page exactly like files: same page size, name search and order parameters.
export async function listCollections(
  userId: bigint,
  params: URLSearchParams = new URLSearchParams(),
): Promise<CollectionPage> {
  const page = libraryPageNumber(params);
  const q = (params.get('q') || '').trim().slice(0, 255);
  const where: Prisma.CollectionWhereInput = {
    user_id: userId,
    ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
  };
  const direction = params.get('order') === 'oldest' ? 'asc' : 'desc';
  const [total, rows] = await Promise.all([
    prisma.collection.count({ where }),
    prisma.collection.findMany({
      where,
      orderBy: [{ created_at: direction }, { id: direction }],
      skip: (page - 1) * LIBRARY_PAGE_SIZE,
      take: LIBRARY_PAGE_SIZE,
      include: collectionInclude(userId),
    }),
  ]);
  return {
    collections: await withCovers(userId, rows),
    total,
    page,
    hasMore: page * LIBRARY_PAGE_SIZE < total,
  };
}
export async function collectionSummary(userId: bigint, id: bigint): Promise<LibraryCollection> {
  const row = await prisma.collection.findFirst({
    where: { id, user_id: userId },
    include: collectionInclude(userId),
  });
  if (!row) throw new LibraryError('collectionNotFound', 404);
  const [collection] = await withCovers(userId, [row]);
  return collection;
}
export function libraryName(input: unknown, limit = 255): string {
  // Reject control bytes and path separators in display/download filenames.
  if (
    typeof input !== 'string' ||
    !input.trim() ||
    input.trim().length > limit ||
    Array.from(input).some((char) => char.charCodeAt(0) < 32 || char === '/' || char === '\\')
  )
    throw new LibraryError('invalidName', 422, { name: ['is invalid'] });
  return input.trim();
}
export function libraryDescription(input: unknown, limit = 500): string | null {
  if (input === null) return null;
  if (typeof input !== 'string' || input.trim().length > limit)
    throw new LibraryError('invalidInput', 422, { description: ['is invalid'] });
  return input.trim() || null;
}
export async function updateLibraryFile(
  userId: bigint,
  id: bigint,
  body: { name?: unknown; favorite?: unknown },
) {
  await ownedFile(userId, id);
  const data: Prisma.MediaUpdateInput = {};
  if (body.name !== undefined) data.filename = libraryName(body.name);
  if (body.favorite !== undefined) {
    if (typeof body.favorite !== 'boolean')
      throw new LibraryError('invalidInput', 422, { favorite: ['must be true or false'] });
    data.is_favorite = body.favorite;
  }
  return libraryFile(
    await prisma.media.update({
      where: { id },
      data,
      include: { collections: { select: { collection_id: true } } },
    }),
  );
}
export async function setFileSharing(userId: bigint, id: bigint, enabled: boolean) {
  // Serialize against concurrent copy/revoke requests; never return an obsolete UID.
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const file = await tx.media.findFirst({
      where: { id, user_id: userId },
      include: { collections: { select: { collection_id: true } } },
    });
    if (!file) throw new LibraryError('notFound', 404);
    if (file.is_shared === enabled) return libraryFile(file);
    return libraryFile(
      await tx.media.update({
        where: { id },
        data: enabled
          ? { is_shared: true }
          : { is_shared: false, uid: await generateUniqueMediaUid() },
        include: { collections: { select: { collection_id: true } } },
      }),
    );
  });
}
export async function collectionMembership(
  userId: bigint,
  id: bigint,
  rawIds: unknown,
  add: boolean,
) {
  if (
    !Array.isArray(rawIds) ||
    !rawIds.length ||
    rawIds.length > 200 ||
    rawIds.some((v) => typeof v !== 'string')
  )
    throw new LibraryError('invalidInput', 422, { ids: ['must list 1 to 200 file IDs'] });
  const ids = [...new Set(rawIds.map((v) => libraryId(v as string)))];
  await prisma.$transaction(async (tx) => {
    // Serialize collection deletion/membership operations and quota/file finalization for this owner.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const collection = await tx.collection.findFirst({ where: { id, user_id: userId } });
    if (!collection) throw new LibraryError('collectionNotFound', 404);
    if ((await tx.media.count({ where: { id: { in: ids }, user_id: userId } })) !== ids.length)
      throw new LibraryError('notFound', 404);
    if (add)
      await tx.collectionMedia.createMany({
        data: ids.map((media_id) => ({ collection_id: id, media_id, user_id: userId })),
        skipDuplicates: true,
      });
    else
      await tx.collectionMedia.deleteMany({ where: { collection_id: id, media_id: { in: ids } } });
  });
}
export async function deleteLibraryFile(userId: bigint, id: bigint) {
  const file = await ownedFile(userId, id);
  // Remove database access first. A disk error must never re-expose a deleted share.
  await prisma.media.delete({ where: { id: file.id } });
  await rebuildUserCache(userId);
  await deleteMediaFiles(file.file_data);
}

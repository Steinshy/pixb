import { FILE_DETAILS, fileKind, libraryFile } from '@/lib/server/serializers/library';
export { libraryFile, fileKind } from '@/lib/server/serializers/library';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import {
  getAuthFromRequest,
  getApiKeyFromRequest,
  apiKeyHasScope,
  type ApiKeyScope,
} from '@/lib/server/auth';
import { FILE_IDS_PER_REQUEST } from '@/lib/config/library';
import { documentMatches, documentsContaining } from '@/lib/server/documentSearch';
import { demoBrowseOnly } from '@/lib/server/demo';
import { generateUniqueMediaUid } from '@/lib/server/medias/uid';
import { pageNumber } from '@/lib/server/pagy';
import { parseBigInt } from '@/lib/utils/parseBigInt';
import { monthOf, monthRange } from '@/lib/utils/months';
import type { CollectionPage, LibraryPage, LibraryCollection, LibraryMonth } from '@/types/library';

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
    where: { id, user_id: userId, deleted_at: null, live_photo_id: null },
    include: FILE_DETAILS,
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
/** A collection's own order. Until its owner arranges it, that is newest first. */
export const COLLECTION_ORDER = [
  { position: { sort: 'asc', nulls: 'last' } },
  { media: { timeline_at: 'desc' } },
  { media_id: 'desc' },
] satisfies Prisma.CollectionMediaOrderByWithRelationInput[];
const searchText = (params: URLSearchParams) => (params.get('q') || '').trim().slice(0, 255);
// The files a request asks for, before paging.
async function libraryWhere(
  userId: bigint,
  params: URLSearchParams,
): Promise<Prisma.MediaWhereInput> {
  const where: Prisma.MediaWhereInput = {
    user_id: userId,
    deleted_at: params.get('deleted') === 'true' ? { not: null } : null,
    live_photo_id: null,
  };
  const q = searchText(params);
  if (q) {
    const named: Prisma.MediaWhereInput = { filename: { contains: q, mode: 'insensitive' } };
    const documents = await documentsContaining(userId, q);
    where.AND = documents.length ? { OR: [named, { id: { in: documents } }] } : named;
  }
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
  return where;
}
async function countMonths(where: Prisma.MediaWhereInput): Promise<LibraryMonth[]> {
  const rows = await prisma.media.groupBy({
    by: ['timeline_month'],
    where,
    _count: { _all: true },
    orderBy: { timeline_month: 'desc' },
  });
  return rows.map((row) => ({
    month: monthOf(row.timeline_month.toISOString()),
    count: row._count._all,
  }));
}
/** Months with files, newest first. */
export async function listLibraryMonths(userId: bigint, params: URLSearchParams) {
  return countMonths(await libraryWhere(userId, params));
}
export async function listLibrary(userId: bigint, params: URLSearchParams): Promise<LibraryPage> {
  const page = pageNumber(params);
  const size = LIBRARY_PAGE_SIZE;
  const where = await libraryWhere(userId, params);
  const order = params.get('order');
  const direction = order === 'oldest' ? 'asc' : 'desc';
  const collection = params.get('collection');
  // A collection opens in its own order unless another one is asked for.
  const own = collection && (!order || order === 'custom') ? libraryId(collection) : null;
  const added = order === 'added';
  // `from` starts the list at a month; what comes before it still counts in the total.
  const from = own || added ? null : monthRange(params.get('from'));
  const listed = from
    ? {
        AND: [where, { timeline_at: direction === 'asc' ? { gte: from.start } : { lt: from.end } }],
      }
    : where;
  const skip = (page - 1) * size;
  const [total, left, files, placed] = await Promise.all([
    prisma.media.count({ where }),
    from ? prisma.media.count({ where: listed }) : null,
    own
      ? prisma.collectionMedia
          .findMany({
            where: { collection_id: own, media: where },
            orderBy: COLLECTION_ORDER,
            skip,
            take: size,
            include: { media: { include: FILE_DETAILS } },
          })
          .then((rows) => rows.map(({ media }) => media))
      : prisma.media.findMany({
          where: listed,
          // The timeline: when a photo or video was taken, else when the file was uploaded. IDs
          // grow with every upload, so they alone are the order files were added in.
          orderBy: added ? { id: 'desc' } : [{ timeline_at: direction }, { id: direction }],
          skip,
          take: size,
          include: FILE_DETAILS,
        }),
    collection
      ? prisma.collectionMedia.findFirst({
          where: { collection_id: libraryId(collection), position: { not: null } },
          select: { position: true },
        })
      : null,
  ]);
  // Only an order by date has months: whole ones, also when this page ends inside one. A collection
  // nobody arranged is in that order too.
  const byDate = own ? !placed && order !== 'custom' : !added;
  const months = byDate
    ? await countMonths({
        AND: [where, { timeline_month: { in: files.map((f) => f.timeline_month) } }],
      })
    : null;
  // A file found by its name needs no explanation; one found by its text shows where.
  const q = searchText(params);
  const byText = q ? files.filter((f) => !f.filename.toLowerCase().includes(q.toLowerCase())) : [];
  const matches = await documentMatches(
    userId,
    byText.map((f) => f.id),
    q,
  );
  return {
    files: files.map((f) => {
      const textMatch = matches.get(f.id);
      return { ...libraryFile(f), ...(textMatch && { textMatch }) };
    }),
    total,
    page,
    hasMore: page * size < (left ?? total),
    ...(months && { months }),
    ...(collection && { arranged: Boolean(placed) }),
  };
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
    _count: { select: { medias: { where: { media: { deleted_at: null } } } } },
    medias: {
      where: { media: { user_id: userId, deleted_at: null } },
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
    coverMediaId: coverMedia?.id.toString() ?? null,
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
        where: { id: { in: ids }, user_id: userId, deleted_at: null },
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
    where: {
      collection_id: collectionId,
      media_id: mediaId,
      user_id: userId,
      media: { deleted_at: null },
    },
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
  const page = pageNumber(params);
  const q = (params.get('q') || '').trim().slice(0, 255);
  const where: Prisma.CollectionWhereInput = {
    user_id: userId,
    ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
  };
  const direction = params.get('order') === 'oldest' ? 'asc' : 'desc';
  const [total, deletedFiles, rows] = await Promise.all([
    prisma.collection.count({ where }),
    prisma.media.count({
      where: { user_id: userId, deleted_at: { not: null }, live_photo_id: null },
    }),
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
    deletedFiles,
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
      include: FILE_DETAILS,
    }),
  );
}
export async function setFileSharing(userId: bigint, id: bigint, enabled: boolean) {
  // Serialize against concurrent copy/revoke requests; never return an obsolete UID.
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const file = await tx.media.findFirst({
      where: { id, user_id: userId, deleted_at: null, live_photo_id: null },
      include: FILE_DETAILS,
    });
    if (!file) throw new LibraryError('notFound', 404);
    if (file.is_shared === enabled) return libraryFile(file);
    return libraryFile(
      await tx.media.update({
        where: { id },
        data: enabled
          ? { is_shared: true }
          : {
              is_shared: false,
              uid: await generateUniqueMediaUid(),
              share_password_digest: null,
              share_expires_at: null,
            },
        include: FILE_DETAILS,
      }),
    );
  });
}
export function libraryIds(rawIds: unknown): bigint[] {
  if (
    !Array.isArray(rawIds) ||
    !rawIds.length ||
    rawIds.length > FILE_IDS_PER_REQUEST ||
    rawIds.some((v) => typeof v !== 'string')
  )
    throw new LibraryError('invalidInput', 422, {
      ids: [`must list 1 to ${FILE_IDS_PER_REQUEST} file IDs`],
    });
  return [...new Set(rawIds.map((v) => libraryId(v as string)))];
}
export async function collectionMembership(
  userId: bigint,
  id: bigint,
  rawIds: unknown,
  add: boolean,
) {
  const listed = libraryIds(rawIds);
  await prisma.$transaction(async (tx) => {
    // Serialize collection deletion/membership operations and quota/file finalization for this owner.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${userId})`;
    const collection = await tx.collection.findFirst({ where: { id, user_id: userId } });
    if (!collection) throw new LibraryError('collectionNotFound', 404);
    // The clip of a Live Photo is never in a collection: its photo is.
    const clips = await tx.media.findMany({
      where: { id: { in: listed }, user_id: userId, live_photo_id: { not: null } },
      select: { id: true, live_photo_id: true },
      take: listed.length,
    });
    const photoOf = new Map(clips.map((clip) => [clip.id, clip.live_photo_id]));
    const ids = [...new Set(listed.map((file) => photoOf.get(file) ?? file))];
    const owned = { id: { in: ids }, user_id: userId, deleted_at: null };
    if ((await tx.media.count({ where: owned })) !== ids.length)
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
/** Hides a file everywhere at once. It can be restored until it is removed: deletedFiles.ts. */
export async function deleteLibraryFile(userId: bigint, id: bigint) {
  const { count } = await prisma.media.updateMany({
    where: { id, user_id: userId, deleted_at: null, live_photo_id: null },
    data: { deleted_at: new Date() },
  });
  if (!count) throw new LibraryError('notFound', 404);
}

import { prisma } from '@/lib/db/prisma';
import { FILE_IDS_PER_REQUEST } from '@/lib/config/library';
import { LibraryError } from '@/lib/server/library';
import { FILE_DETAILS, libraryFile } from '@/lib/server/serializers/library';
import type { LibraryFile } from '@/types/library';

type Candidate = { size: number; hash?: string };

function candidates(raw: unknown): Candidate[] {
  const valid =
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.length <= FILE_IDS_PER_REQUEST &&
    raw.every(
      (file) =>
        Number.isSafeInteger(file?.size) &&
        file.size > 0 &&
        (file.hash === undefined ||
          (typeof file.hash === 'string' && /^[0-9a-f]{64}$/.test(file.hash))),
    );
  if (!valid)
    throw new LibraryError('invalidInput', 422, {
      files: [
        `must list 1 to ${FILE_IDS_PER_REQUEST} files, each with a size and optionally a SHA-256 hash`,
      ],
    });
  return raw;
}

/**
 * For each file about to be added, the oldest file of this library with the same contents, or null.
 * Without a hash only the sizes are compared, which tells the caller which files are worth hashing.
 */
export async function findDuplicates(
  userId: bigint,
  raw: unknown,
): Promise<(LibraryFile | null)[]> {
  const files = candidates(raw);
  const library = { user_id: userId, deleted_at: null };
  const sizes = files.filter((file) => !file.hash).map((file) => BigInt(file.size));
  const hashed = files.filter((file) => file.hash);
  const [bySize, byHash] = await Promise.all([
    sizes.length
      ? prisma.media.groupBy({
          by: ['size'],
          where: { ...library, size: { in: sizes }, content_hash: { not: null } },
          _min: { id: true },
        })
      : [],
    hashed.length
      ? prisma.media.groupBy({
          by: ['size', 'content_hash'],
          where: {
            ...library,
            size: { in: hashed.map((file) => BigInt(file.size)) },
            content_hash: { in: hashed.map((file) => file.hash!) },
          },
          _min: { id: true },
        })
      : [],
  ]);
  const found = new Map<string, bigint>();
  for (const group of bySize) found.set(`${group.size}:`, group._min.id!);
  for (const group of byHash) found.set(`${group.size}:${group.content_hash}`, group._min.id!);
  const medias = found.size
    ? await prisma.media.findMany({
        where: { ...library, id: { in: [...found.values()] } },
        include: { ...FILE_DETAILS, live_photo: { include: FILE_DETAILS } },
        take: FILE_IDS_PER_REQUEST,
      })
    : [];
  // The clip of a Live Photo is known to its owner as the photo.
  const byId = new Map(medias.map((media) => [media.id, libraryFile(media.live_photo ?? media)]));
  return files.map((file) => byId.get(found.get(`${file.size}:${file.hash ?? ''}`) ?? 0n) ?? null);
}

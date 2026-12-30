import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { LibraryError, libraryIds } from '@/lib/server/library';
import { readCaptureDate } from '@/lib/server/medias/captureDate';
import { fillFileDetails, UNREAD_FILE } from '@/lib/server/medias/fileDetails';
import { isFileDay } from '@/lib/utils/days';

const READ_AT_ONCE = 8;

/** The same change for several files at once: `favorite`, `date` or both. */
export async function updateFiles(userId: bigint, body: unknown): Promise<number> {
  const { ids, favorite, date } = (body ?? {}) as Record<string, unknown>;
  if (favorite === undefined && date === undefined) throw new LibraryError('invalidInput', 422);
  if (favorite !== undefined && typeof favorite !== 'boolean')
    throw new LibraryError('invalidInput', 422, { favorite: ['must be true or false'] });
  if (date !== undefined && date !== null && !(typeof date === 'string' && isFileDay(date)))
    throw new LibraryError('invalidDate', 422, { date: ['is invalid'] });
  const files = libraryIds(ids);
  const where = {
    id: { in: files },
    user_id: userId,
    deleted_at: null,
    live_photo_id: null,
  } satisfies Prisma.MediaWhereInput;
  let count = 0;
  if (favorite !== undefined)
    ({ count } = await prisma.media.updateMany({ where, data: { is_favorite: favorite } }));
  if (typeof date === 'string') count = await setDay(userId, files, where, date);
  if (date === null) count = await resetDates(files, where);
  if (!count) throw new LibraryError('notFound', 404);
  return count;
}

/** Moves files to a day. Each keeps its time, so files of one day stay in order. */
async function setDay(
  userId: bigint,
  ids: bigint[],
  where: Prisma.MediaWhereInput,
  day: string,
): Promise<number> {
  // A date marks a file as read, so one still waiting for that is read first.
  const unread = await prisma.media.findMany({
    where: { ...where, captured_at: null },
    select: UNREAD_FILE,
    take: ids.length,
  });
  for (const media of unread) await fillFileDetails(media);
  return prisma.$executeRaw`
    UPDATE "medias"
    SET "captured_at" = ${day}::date + "timeline_at"::time, "updated_at" = now() AT TIME ZONE 'UTC'
    WHERE "id" = ANY(${ids}) AND "user_id" = ${userId} AND "deleted_at" IS NULL
      AND "live_photo_id" IS NULL`;
}

/** Goes back to the date in each original, or its upload time when it has none. */
async function resetDates(ids: bigint[], where: Prisma.MediaWhereInput): Promise<number> {
  const files = await prisma.media.findMany({ where, select: UNREAD_FILE, take: ids.length });
  let count = 0;
  for (let start = 0; start < files.length; start += READ_AT_ONCE) {
    const saved = await Promise.all(
      files.slice(start, start + READ_AT_ONCE).map(async (media) => {
        const taken = await readCaptureDate(media.file_data, media.mime_type);
        return prisma.media.updateMany({
          where: { ...where, id: media.id },
          data: { captured_at: taken ?? media.created_at },
        });
      }),
    );
    count += saved.reduce((sum, result) => sum + result.count, 0);
  }
  return count;
}

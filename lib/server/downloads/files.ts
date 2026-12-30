import { stat } from 'node:fs/promises';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { mediaFilePath, serveFile } from '@/lib/server/fileProxy';
import { LibraryError } from '@/lib/server/library';
import { logger } from '@/lib/server/logger';
import { MISSING_FILES_HEADER } from '@/lib/utils/downloads';
import { clipName, uniqueNames } from './names';
import type { ZipEntry } from './zip';
import { zipResponse } from './zipResponse';

const PAGE_SIZE = 500;

type DownloadFile = ZipEntry & { uid: string };

// Reads the list page by page. Only names, paths and sizes are kept, never file contents.
async function readableFiles(where: Prisma.MediaWhereInput) {
  const files: DownloadFile[] = [];
  const nameFor = uniqueNames();
  let found = 0;
  let clips = 0;
  let after = 0n;
  for (;;) {
    const page = await prisma.media.findMany({
      where: { AND: [where, { id: { gt: after }, deleted_at: null, live_photo_id: null }] },
      orderBy: { id: 'asc' },
      take: PAGE_SIZE,
      select: {
        id: true,
        uid: true,
        filename: true,
        file_data: true,
        timeline_at: true,
        live_clip: { select: { uid: true, filename: true, file_data: true } },
      },
    });
    // The clip of a Live Photo comes right after its photo.
    const originals = page.flatMap(({ live_clip: clip, ...photo }) =>
      clip
        ? [
            photo,
            {
              ...clip,
              filename: clipName(photo.filename, clip.filename),
              timeline_at: photo.timeline_at,
            },
          ]
        : [photo],
    );
    clips += originals.length - page.length;
    const checked = await Promise.all(
      originals.map(async (media) => {
        const path = await mediaFilePath(media.file_data).catch(() => null);
        const info = path && (await stat(path).catch(() => null));
        return path && info && info.isFile() ? { media, path, size: info.size } : null;
      }),
    );
    for (const file of checked)
      if (file)
        files.push({
          uid: file.media.uid,
          name: nameFor(file.media.filename),
          path: file.path,
          size: file.size,
          date: file.media.timeline_at,
        });
    found += page.length;
    if (page.length < PAGE_SIZE) return { files, found, clips };
    after = page[page.length - 1].id;
  }
}

/**
 * Original files as one download: a single file as itself, several as a ZIP called `name`.
 * Files that can't be read are left out and counted in a header, so the page can say so.
 * The caller has already checked that the visitor may download everything `where` matches.
 */
export async function downloadFiles(
  request: Request,
  where: Prisma.MediaWhereInput,
  name: string,
  requested = 0,
): Promise<Response> {
  const { files, found, clips } = await readableFiles(where);
  if (!files.length) throw new LibraryError('notFound', 404);
  const missing = Math.max(requested, found) + clips - files.length;
  if (missing) logger.warn({ missing }, 'Some files are missing from a download');
  const response =
    files.length === 1
      ? await serveFile({
          virtualPath: files[0].uid,
          variant: 'original',
          download: true,
          request,
          authorize: async () => true,
        })
      : zipResponse(request, files, name);
  response.headers.set(MISSING_FILES_HEADER, String(missing));
  return response;
}

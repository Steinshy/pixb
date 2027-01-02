import { open } from 'node:fs/promises';
import { prisma } from '@/lib/db/prisma';
import { mediaFilePath } from '@/lib/server/fileProxy';
import { isText } from '@/lib/utils/mimeTypes';
import { firstLines, TEXT_START_BYTES } from '@/lib/utils/textFile';
import type { LibraryFile } from '@/types/library';

async function readStart(storedPath: string): Promise<string> {
  const file = await open(await mediaFilePath(storedPath), 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(TEXT_START_BYTES));
    return firstLines(buffer.subarray(0, bytesRead));
  } finally {
    await file.close();
  }
}

/**
 * One page of files, its text files with their first lines, so their tiles show with the page
 * instead of after its scripts. What can't be read here is left to the tile.
 */
export async function withTextStarts(userId: bigint, files: LibraryFile[]): Promise<LibraryFile[]> {
  const ids = files.filter((file) => isText(file.mime)).map((file) => BigInt(file.id));
  if (!ids.length) return files;
  const stored = await prisma.media
    .findMany({
      where: { id: { in: ids }, user_id: userId },
      select: { id: true, file_data: true },
      take: ids.length,
    })
    .catch(() => []);
  const starts = new Map(
    await Promise.all(
      stored.map(
        async ({ id, file_data }) =>
          [id.toString(), await readStart(file_data).catch(() => undefined)] as const,
      ),
    ),
  );
  return files.map((file) => {
    const textStart = starts.get(file.id);
    return textStart === undefined ? file : { ...file, textStart };
  });
}

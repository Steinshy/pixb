import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

// About 80,000 words: a long book is searchable from its beginning.
const MAX_TEXT_LENGTH = 500_000;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const READ_MS = 45_000;
// Only reached when one step hangs; the worker stops by itself before.
const TIMEOUT_MS = 60_000;
const QUEUE_BATCH = 1000;
const WORKER_PATH = 'lib/server/medias/documentText.worker.mjs';

const OFFICE = 'application/vnd.openxmlformats-officedocument.';
const OPEN = 'application/vnd.oasis.opendocument.';
const KINDS = new Map<string, string>(
  Object.entries({
    'application/pdf': 'pdf',
    'application/json': 'plain',
    'application/xml': 'markup',
    'text/html': 'markup',
    'text/xml': 'markup',
    [`${OFFICE}wordprocessingml.document`]: 'word',
    [`${OFFICE}presentationml.presentation`]: 'slides',
    [`${OFFICE}spreadsheetml.sheet`]: 'sheet',
    [`${OPEN}text`]: 'open',
    [`${OPEN}spreadsheet`]: 'open',
    [`${OPEN}presentation`]: 'open',
  }),
);
const kindOf = (mime: string) => {
  const type = mime.split(';')[0].trim().toLowerCase();
  return KINDS.get(type) ?? (type.startsWith('text/') ? 'plain' : null);
};

/** Whether a file has words that search can find. */
export const hasDocumentText = (mime: string): boolean => kindOf(mime) !== null;

/**
 * A document's words on one line, or '' when there are none: a scan, a locked or a damaged file.
 * Throws when the failure isn't the file's own, so it can be tried again.
 */
export async function readDocumentText(sourcePath: string, mime: string): Promise<string> {
  const kind = kindOf(mime);
  if (!kind) return '';
  // A text file is only read from its start, however large.
  if (kind !== 'plain' && kind !== 'markup' && (await stat(sourcePath)).size > MAX_FILE_BYTES)
    return '';
  const worker = new Worker(path.join(/* turbopackIgnore: true */ process.cwd(), WORKER_PATH), {
    workerData: { sourcePath, kind, maxLength: MAX_TEXT_LENGTH, stopAfterMs: READ_MS },
    resourceLimits: { maxOldGenerationSizeMb: 512 },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const text = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => resolve(''), TIMEOUT_MS);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('Document worker stopped without an answer')));
    });
    return searchable(text).slice(0, MAX_TEXT_LENGTH).toWellFormed();
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

/** One space between words, so a phrase is found across lines; no characters PostgreSQL refuses. */
export function searchable(text: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what must go
  return text.replace(/[\s\u0000-\u001f\u007f\u00ad\ufffe\uffff]+/g, ' ').trim();
}

export async function saveDocumentText(media: {
  id: bigint;
  user_id: bigint;
  file_data: string;
  mime_type: string;
}): Promise<void> {
  const content = await readDocumentText(media.file_data, media.mime_type);
  await prisma.mediaText.upsert({
    where: { media_id: media.id },
    create: { media_id: media.id, user_id: media.user_id, content },
    update: { content },
  });
}

/** Queues documents not read yet, such as older ones. Returns false when more are left. */
export async function queueDocumentTexts(): Promise<boolean> {
  const readable = {
    OR: [{ mime_type: { in: [...KINDS.keys()] } }, { mime_type: { startsWith: 'text/' } }],
  } satisfies Prisma.MediaWhereInput;
  const pending = await prisma.media.findMany({
    // One that failed for good keeps its job, so it isn't tried forever.
    where: { ...readable, text: null, jobs: { none: { kind: 'text' } } },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: QUEUE_BATCH,
  });
  if (pending.length)
    await prisma.mediaJob.createMany({
      data: pending.map(({ id }) => ({ media_id: id, kind: 'text' })),
      skipDuplicates: true,
    });
  return pending.length < QUEUE_BATCH;
}

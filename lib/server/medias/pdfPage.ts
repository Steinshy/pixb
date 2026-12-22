import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

export type PdfPage = { width: number; height: number; data: Uint8Array };

const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB
const RENDER_TIMEOUT_MS = 15_000;
const WORKER_PATH = 'lib/server/medias/pdfPage.worker.mjs';

/**
 * A PDF's first page as RGBA pixels, or null when it can't be shown: locked, damaged, too big or
 * too slow to draw. Throws when the failure isn't the PDF's own, so it can be tried again.
 */
export async function renderPdfPage(
  sourcePath: string,
  size: { width: number; maxHeight: number },
  timeoutMs = RENDER_TIMEOUT_MS,
): Promise<PdfPage | null> {
  if ((await stat(sourcePath)).size > MAX_PDF_BYTES) return null;
  const worker = new Worker(path.join(/* turbopackIgnore: true */ process.cwd(), WORKER_PATH), {
    workerData: { sourcePath, ...size },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<PdfPage | null>((resolve, reject) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('PDF worker stopped without an answer')));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

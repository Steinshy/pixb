import { Readable } from 'node:stream';
import { attachmentHeader, safeFileName } from './names';
import { zipChunks, type ZipEntry } from './zip';

/** Original files as one ZIP called `name`. */
export function zipResponse(
  request: Request | undefined,
  files: ZipEntry[],
  name: string,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/zip',
    'Content-Disposition': attachmentHeader(`${safeFileName(name)}.zip`),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request?.method === 'HEAD') return new Response(null, { headers });
  const stream = Readable.from(zipChunks(files), { objectMode: false });
  return new Response(Readable.toWeb(stream) as ReadableStream, { headers });
}

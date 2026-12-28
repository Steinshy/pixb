import type { ImportItem } from '@/lib/import/types';
import { createUppy } from '../uploads/createUppy';

type Sending = {
  resolve: (id: string | null) => void;
  reject: (cause: unknown) => void;
  onProgress: (bytes: number) => void;
};

/** Sends the files of an import. `send` gives the ID of the new file, if PixB's answer had it. */
export async function createImportUploader(userId: string, limit: number) {
  const sending = new Map<string, Sending>();
  let closed = false;
  const uppy = await createUppy({
    // Set by `send`: everything that makes it the same upload, contents and details.
    fileId: (file) => String(file.meta.importId),
    metaFields: ['filename', 'filetype', 'captured', 'modified', 'favorite'],
    limit,
  });
  const settle = (id: string | undefined, finish: (file: Sending) => void) => {
    const file = id && sending.get(id);
    if (!file) return;
    sending.delete(id);
    // Only once Uppy is through with it: removing a file it still follows deletes the upload.
    queueMicrotask(() => uppy.removeFile(id));
    finish(file);
  };
  uppy.on('upload-progress', (file, { bytesUploaded }) => {
    if (file) sending.get(file.id)?.onProgress(Number(bytesUploaded) || 0);
  });
  uppy.on('upload-success', (file, response) =>
    settle(file?.id, ({ resolve }) => {
      const { xhr } = (response.body ?? {}) as { xhr?: XMLHttpRequest };
      resolve(xhr?.getResponseHeader('X-Pixb-File') ?? null);
    }),
  );
  uppy.on('upload-error', (file, error) => settle(file?.id, ({ reject }) => reject(error)));
  return {
    send: (item: ImportItem, data: Blob, onProgress: Sending['onProgress']) =>
      new Promise<string | null>((resolve, reject) => {
        // A file still being unpacked when the import stopped: nothing would ever answer for it.
        if (closed) throw new Error('Import stopped');
        const captured = item.captured ?? '';
        const modified = item.modified ?? '';
        const favorite = item.favorite ? 'true' : '';
        const importId = `import:${JSON.stringify([userId, item.key, item.size, item.crc32, captured, modified, favorite])}`;
        if (sending.has(importId)) throw new Error('Already being sent');
        sending.set(importId, { resolve, reject, onProgress });
        try {
          uppy.addFile({
            name: item.name,
            data,
            meta: {
              importId,
              filename: item.name,
              // A file from a ZIP has no type: PixB finds it from the name.
              filetype: 'application/octet-stream',
              captured,
              modified,
              favorite,
            },
          });
        } catch (cause) {
          sending.delete(importId);
          reject(cause);
        }
      }),
    /** Gives up on what is being sent. */
    close: () => {
      closed = true;
      const left = [...sending.values()];
      sending.clear();
      uppy.destroy();
      for (const { reject } of left) reject(new Error('Import stopped'));
    },
  };
}
export type ImportUploader = Awaited<ReturnType<typeof createImportUploader>>;

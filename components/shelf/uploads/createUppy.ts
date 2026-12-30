import type Uppy from '@uppy/core';
import type { UppyFile } from '@uppy/core';

type File = Pick<UppyFile<Record<string, unknown>, Record<string, never>>, 'id' | 'meta'>;

/** The uploader behind every upload; each caller has its own, so their queues never mix. */
export async function createUppy({
  fileId,
  metaFields,
  limit,
}: {
  /** Also decides which half-sent upload is carried on: the same ID means the same contents. */
  fileId: (file: File, files: Record<string, unknown>) => string;
  /** Uppy sends each of these as text, even when it is missing: always set them. */
  metaFields: string[];
  /** Files sent at the same time. */
  limit?: number;
}): Promise<Uppy> {
  const [{ default: UppyClass }, { default: Tus }] = await Promise.all([
    import('@uppy/core'),
    import('@uppy/tus'),
  ]);
  const uppy = new UppyClass({
    autoProceed: true,
    allowMultipleUploadBatches: true,
    onBeforeFileAdded: (file, files) => ({ ...file, id: fileId(file, files) }),
  });
  uppy.use(Tus, {
    endpoint: '/files',
    withCredentials: true,
    chunkSize: 10 * 1024 * 1024,
    retryDelays: [0, 1000, 3000, 5000],
    removeFingerprintOnSuccess: true,
    allowedMetaFields: metaFields,
    ...(limit ? { limit } : {}),
  });
  return uppy;
}

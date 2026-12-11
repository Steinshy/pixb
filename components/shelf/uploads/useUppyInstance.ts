import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type Uppy from '@uppy/core';
import type { QueueItem, StorageState } from './types';

export function useUppyInstance({
  userId,
  mounted,
  refresh,
  setQueue,
  setStorage,
}: {
  userId: string | undefined;
  mounted: RefObject<boolean>;
  refresh: () => void;
  setQueue: Dispatch<SetStateAction<QueueItem[]>>;
  setStorage: Dispatch<SetStateAction<StorageState>>;
}) {
  const uppy = useRef<Uppy | null>(null);
  const completedFiles = useRef(new Set<string>());
  const ensure = useCallback(async () => {
    if (uppy.current) return uppy.current;
    // Callers run through the serialized additions chain, so initialization never overlaps.
    const [{ default: UppyClass }, { default: Tus }] = await Promise.all([
      import('@uppy/core'),
      import('@uppy/tus'),
    ]);
    const instance = new UppyClass({
      autoProceed: true,
      allowMultipleUploadBatches: true,
      onBeforeFileAdded(file, files) {
        // TUS fingerprints include the account, destination, and copy number
        // so repeated selections can upload independently.
        const baseId = `pixb:${userId ?? ''}:${file.meta.collection || ''}:${file.id}`;
        let id = baseId;
        for (let copy = 2; files[id]; copy++) id = `${baseId}:${copy}`;
        return { ...file, id };
      },
    });
    instance.use(Tus, {
      endpoint: '/files',
      withCredentials: true,
      chunkSize: 10 * 1024 * 1024,
      retryDelays: [0, 1000, 3000, 5000],
      removeFingerprintOnSuccess: true,
      allowedMetaFields: ['name', 'type', 'filename', 'filetype', 'collection'],
    });
    const sync = () => {
      if (!mounted.current) return;
      setQueue(
        instance.getFiles().map((f) => ({
          id: f.id,
          name: f.name || '',
          progress: f.progress.percentage || 0,
          error: f.error ? String(f.error) : null,
          complete: !!f.progress.uploadComplete,
          size: f.size ?? 0,
        })),
      );
    };
    instance.on('file-added', sync);
    instance.on('file-removed', (file) => {
      if (file) completedFiles.current.delete(file.id);
      sync();
    });
    instance.on('upload-progress', sync);
    instance.on('upload-error', sync);
    instance.on('upload-retry', sync);
    instance.on('upload-success', () => {
      let savedBytes = 0;
      for (const file of instance.getFiles()) {
        if (file.progress.uploadComplete && !file.error && !completedFiles.current.has(file.id)) {
          completedFiles.current.add(file.id);
          savedBytes += file.size ?? 0;
        }
      }
      // Keep saved bytes in the quota preview even if the queue closes before it refreshes.
      if (savedBytes) {
        setStorage((current) => ({ ...current, savedBytes: current.savedBytes + savedBytes }));
      }
      sync();
      refresh();
    });
    if (!mounted.current) {
      instance.destroy();
      throw new Error('Upload provider closed');
    }
    uppy.current = instance;
    return instance;
  }, [refresh, userId, mounted, setQueue, setStorage]);
  return { uppy, ensure };
}

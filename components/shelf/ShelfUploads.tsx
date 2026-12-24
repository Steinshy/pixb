'use client';
import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import {
  addToast,
  ToastProvider,
  type ToastAction,
  type ToastColor,
} from '@/components/ui/primitives';
import UserContext from '@/lib/contexts/UserContext';
import type { QuotaType, UserResponseType } from '@/types';
import { shelfApi } from './api';
import { useImportRun } from './imports/useImportRun';
import type { ImportRun } from './imports/importRun';
import { DuplicatesDialog } from './uploads/DuplicatesDialog';
import { UploadQueue } from './uploads/UploadQueue';
import type { QueueItem, StorageState } from './uploads/types';
import { useUploadAdditions } from './uploads/useUploadAdditions';
import { useUploadDrop } from './uploads/useUploadDrop';
import { useUppyInstance } from './uploads/useUppyInstance';

const UPLOAD_QUEUE_DISMISS_MS = 2000;

type UploadContext = {
  /** True when this account may neither add nor delete files, such as a browse-only demo. */
  readOnly: boolean;
  dragging: boolean;
  choose: (collection?: string) => void;
  revision: number;
  refresh: () => void;
  notify: (message: string, color?: ToastColor, description?: string, action?: ToastAction) => void;
  quota: QuotaType | null;
  pendingBytes: number;
  pendingFileCount: number;
  quotaError: boolean;
  quotaIssue: boolean;
  dismissQuotaIssue: () => void;
  refreshQuota: () => Promise<void>;
  importRun: ImportRun;
};
const Context = createContext<UploadContext | null>(null);
export function useShelfUploads() {
  const value = useContext(Context);
  if (!value) throw new Error('ShelfUploads is required');
  return value;
}
export function ShelfUploads({
  children,
  readOnly = false,
}: {
  children: React.ReactNode;
  readOnly?: boolean;
}) {
  const t = useTranslations('shelf');
  const user = useContext(UserContext);
  const userId = user.data?.id;
  const input = useRef<HTMLInputElement>(null),
    clearButton = useRef<HTMLButtonElement>(null),
    collection = useRef<string | undefined>(undefined),
    mounted = useRef(true),
    revisionRef = useRef(0),
    quotaRequest = useRef(0);
  const [queue, setQueue] = useState<QueueItem[]>([]),
    [revision, setRevision] = useState(0),
    [storage, setStorage] = useState<StorageState>({
      quota: user.data?.attributes.quota ?? null,
      savedBytes: 0,
    }),
    [quotaError, setQuotaError] = useState(false),
    [quotaIssue, setQuotaIssue] = useState(false);
  const refresh = useCallback(() => {
    // Invalidate responses immediately, including ones completing before the next effect.
    quotaRequest.current++;
    revisionRef.current++;
    setRevision(revisionRef.current);
  }, []);
  const refreshQuota = useCallback(async () => {
    if (!userId) return;
    const request = ++quotaRequest.current;
    try {
      const result = await shelfApi<UserResponseType>('/api/v1/user', { cache: 'no-store' });
      if (!mounted.current || request !== quotaRequest.current) return;
      setStorage({ quota: result.attributes.quota, savedBytes: 0 });
      setQuotaError(false);
    } catch {
      if (mounted.current && request === quotaRequest.current) setQuotaError(true);
    }
  }, [userId]);
  useEffect(() => {
    void refreshQuota();
  }, [revision, refreshQuota]);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible') void refreshQuota();
    };
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refreshQuota]);
  const notify = useCallback(
    (title: string, color: ToastColor = 'success', description?: string, action?: ToastAction) =>
      addToast({ title, color, description, action }),
    [],
  );
  const { uppy, ensure } = useUppyInstance({ userId, mounted, refresh, setQueue, setStorage });
  const { add, retry, duplicates } = useUploadAdditions({
    ensure,
    uppy,
    mounted,
    quota: storage.quota,
    refreshQuota,
    notify,
    setQuotaIssue,
  });
  const importRun = useImportRun(refresh);
  const dragging = useUploadDrop(add, !readOnly);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      quotaRequest.current++;
      uppy.current?.destroy();
      uppy.current = null;
    };
  }, []);
  useEffect(() => {
    const instance = uppy.current;
    if (!instance || !queue.length || queue.some((file) => !file.complete || file.error)) return;
    const timer = setTimeout(() => {
      const files = instance.getFiles();
      if (files.length && files.every((file) => file.progress.uploadComplete && !file.error)) {
        instance.removeFiles(files.map((file) => file.id));
      }
    }, UPLOAD_QUEUE_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [queue]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (duplicates.waiting || queue.some((f) => !f.complete && !f.error)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [queue, duplicates.waiting]);
  const pendingFiles = queue.filter((file) => !file.complete && !file.error);
  return (
    <Context.Provider
      value={{
        readOnly,
        dragging,
        choose: (id) => {
          if (readOnly) return;
          collection.current = id;
          input.current?.click();
        },
        revision,
        refresh,
        notify,
        quota: storage.quota,
        pendingBytes: pendingFiles.reduce((total, file) => total + file.size, storage.savedBytes),
        pendingFileCount: pendingFiles.length,
        quotaError,
        quotaIssue,
        dismissQuotaIssue: () => setQuotaIssue(false),
        refreshQuota,
        importRun,
      }}
    >
      {children}
      {!readOnly && (
        <input
          hidden
          ref={input}
          type="file"
          multiple
          onChange={(e) => {
            void add(Array.from(e.target.files || []), collection.current);
            e.target.value = '';
          }}
        />
      )}
      <span className="sr-only" role="status">
        {dragging ? t('releaseToUpload') : ''}
      </span>
      <UploadQueue
        queue={[...duplicates.checking, ...queue]}
        uppy={uppy}
        clearButton={clearButton}
        retry={retry}
      />
      <DuplicatesDialog duplicates={duplicates} refresh={refresh} notify={notify} />
      <ToastProvider />
    </Context.Provider>
  );
}

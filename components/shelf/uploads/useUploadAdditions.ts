import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import type Uppy from '@uppy/core';
import type { ToastColor } from '@/components/ui/primitives';
import type { QuotaType } from '@/types';
import { shelfApi } from '../api';
import { useDuplicates } from './useDuplicates';

export function useUploadAdditions({
  ensure,
  uppy,
  mounted,
  quota,
  refreshQuota,
  notify,
  setQuotaIssue,
}: {
  ensure: () => Promise<Uppy>;
  uppy: RefObject<Uppy | null>;
  mounted: RefObject<boolean>;
  quota: QuotaType | null;
  refreshQuota: () => Promise<void>;
  notify: (message: string, color?: ToastColor, description?: string) => void;
  setQuotaIssue: Dispatch<SetStateAction<boolean>>;
}) {
  const t = useTranslations('shelf');
  const additions = useRef(Promise.resolve());
  const checkSelection = useCallback(
    async (instance: Uppy, sizes: number[]) => {
      const size = sizes.reduce((total, value) => total + value, 0);
      // The server remains authoritative. Unlimited accounts need no quota preflight.
      if (!size || !quota || quota.unlimited) return true;
      const pending = instance
        .getFiles()
        .filter((file) => !file.progress.uploadComplete && !file.error)
        .reduce((total, file) => total + (file.size ?? 0), 0);
      const result = await shelfApi<{ allowed: boolean; code?: string }>(
        '/api/v1/user/check_quota',
        {
          method: 'POST',
          body: JSON.stringify({
            size: size + pending,
            largestFileSize: sizes.reduce((largest, value) => Math.max(largest, value), 0),
          }),
        },
      );
      if (result.allowed) return true;
      if (result.code === 'quota_exceeded') setQuotaIssue(true);
      else notify(t(result.code === 'file_too_large' ? 'fileTooLarge' : 'uploadFailed'), 'danger');
      void refreshQuota();
      return false;
    },
    [quota, refreshQuota, t, notify, setQuotaIssue, mounted],
  );
  const upload = useCallback(
    (files: File[], target?: string) => {
      // Serialize overlapping picker/drop/paste selections so each preflight sees the preceding batch.
      additions.current = additions.current.then(async () => {
        if (!files.length || !mounted.current) return;
        setQuotaIssue(false);
        try {
          const instance = await ensure();
          if (
            !mounted.current ||
            !(await checkSelection(
              instance,
              files.map((file) => file.size),
            ))
          )
            return;
          if (!mounted.current) return;
          for (const file of files) {
            try {
              instance.addFile({
                name: file.name,
                type: file.type,
                data: file,
                meta: {
                  filename: file.name,
                  filetype: file.type,
                  // Uppy stringifies every allowed field, including missing values.
                  collection: target ?? '',
                },
              });
            } catch {
              notify(t('uploadRejected'), 'danger');
            }
          }
        } catch {
          if (mounted.current) notify(t('uploadFailed'), 'danger');
        }
      });
      return additions.current;
    },
    [ensure, checkSelection, t, notify],
  );
  const { split, compare, ...duplicates } = useDuplicates({ mounted, upload });
  const add = useCallback(
    async (files: File[], target?: string) => {
      if (!files.length) return;
      const { fresh, similar } = await split(files);
      // Comparing contents takes a while for large files: new files don't wait for it.
      if (similar.length) void compare(similar, target);
      await upload(fresh, target);
    },
    [split, compare, upload],
  );
  const retry = async (id: string) => {
    additions.current = additions.current.then(async () => {
      try {
        const instance = uppy.current;
        const file = instance?.getFile(id);
        if (!instance || !file) return;
        setQuotaIssue(false);
        if ((await checkSelection(instance, [file.size ?? 0])) && mounted.current) {
          // Serialize quota preflight/start, not the lifetime of the transfer.
          void instance.retryUpload(id).catch(() => {
            if (mounted.current) notify(t('uploadFailed'), 'danger');
          });
        }
      } catch {
        if (mounted.current) notify(t('uploadFailed'), 'danger');
      }
    });
    return additions.current;
  };
  return { add, retry, duplicates };
}

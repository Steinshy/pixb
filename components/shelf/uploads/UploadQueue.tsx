'use client';

import { useCallback, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Check, RotateCw, X } from 'lucide-react';
import type Uppy from '@uppy/core';
import { MotionList, MotionPresence } from '@/components/ui/MotionPresence';
import { IconButton } from '@/components/ui/ShelfButtons';
import type { QueueItem } from './types';

export function UploadQueue({
  queue,
  uppy,
  clearButton,
  retry,
}: {
  queue: QueueItem[];
  uppy: RefObject<Uppy | null>;
  clearButton: RefObject<HTMLButtonElement | null>;
  retry: (id: string) => Promise<void>;
}) {
  const t = useTranslations('shelf');
  const getClearButton = useCallback(() => clearButton.current, [clearButton]);
  return (
    <MotionPresence
      present={queue.length > 0}
      getExitFocus={() => document.querySelector<HTMLButtonElement>('button.upload-button')}
      className="upload-queue"
      role="complementary"
      aria-label={t('uploads')}
    >
      <header>
        <strong>{t('uploads')}</strong>
        <IconButton
          ref={clearButton}
          aria-label={t('clearCompleted')}
          onClick={() =>
            uppy.current
              ?.getFiles()
              .filter((f) => f.progress.uploadComplete)
              .forEach((f) => uppy.current?.removeFile(f.id))
          }
        >
          <Check size={16} />
        </IconButton>
      </header>
      <div className="upload-queue-list">
        <MotionList items={queue} getKey={(file) => file.id} getExitFocus={getClearButton}>
          {(file) => (
            <div className="queue-item" data-complete={file.complete}>
              <div>
                <span title={file.name}>{file.name}</span>
                <small role={file.error ? 'alert' : undefined}>
                  {file.error
                    ? t(
                        /507|storageFull|ENOSPC|EDQUOT/i.test(file.error)
                          ? 'storageFull'
                          : /503|storageUnavailable|EROFS|EACCES|EPERM/i.test(file.error)
                            ? 'storageUnavailable'
                            : /quota/i.test(file.error)
                              ? 'quotaExceeded'
                              : /413|limit|too large/i.test(file.error)
                                ? 'fileTooLarge'
                                : /type not allowed/i.test(file.error)
                                  ? 'fileTypeNotAllowed'
                                  : 'uploadFailed',
                      )
                    : file.complete
                      ? t('saved')
                      : t('uploadProgress', { percent: Math.round(file.progress) })}
                </small>
                <progress max={100} value={file.progress} aria-label={file.name} />
              </div>
              {file.error && (
                <IconButton aria-label={t('retry')} onClick={() => void retry(file.id)}>
                  <RotateCw size={15} />
                </IconButton>
              )}
              <IconButton
                aria-label={t(file.complete ? 'dismiss' : 'cancelUpload')}
                onClick={() => uppy.current?.removeFile(file.id)}
              >
                <X size={15} />
              </IconButton>
            </div>
          )}
        </MotionList>
      </div>
    </MotionPresence>
  );
}

'use client';

import { useCallback, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { uploadErrorKey } from '@/lib/utils/uploadErrors';
import { Check, RotateCw, X } from 'lucide-react';
import type Uppy from '@uppy/core';
import { MotionList, MotionPresence } from '@/components/ui/MotionPresence';
import { IconButton } from '@/components/ui/ShelfButtons';
import type { ImportRun } from '../imports/importRun';
import { ImportBar } from './ImportBar';
import type { QueueItem } from './types';

export function UploadQueue({
  queue,
  uppy,
  clearButton,
  retry,
  importRun,
}: {
  queue: QueueItem[];
  uppy: RefObject<Uppy | null>;
  clearButton: RefObject<HTMLButtonElement | null>;
  retry: (id: string) => Promise<void>;
  importRun: ImportRun;
}) {
  const t = useTranslations('shelf');
  const getClearButton = useCallback(() => clearButton.current, [clearButton]);
  return (
    <div className="upload-dock">
      <ImportBar run={importRun} />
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
              <div className="queue-item" data-complete={file.complete} data-failed={!!file.error}>
                <div>
                  <span title={file.name}>{file.name}</span>
                  <small role={file.error ? 'alert' : undefined}>
                    {file.checking
                      ? t('uploadChecking')
                      : file.error
                        ? t(uploadErrorKey(file.error))
                        : file.complete
                          ? t('saved')
                          : t('uploadProgress', { percent: Math.round(file.progress) })}
                  </small>
                  {/* A refused file may have sent every byte: a full bar would read as success. */}
                  {!file.checking && (
                    <progress
                      max={100}
                      value={file.progress}
                      aria-label={file.name}
                      aria-hidden={!!file.error}
                    />
                  )}
                </div>
                {file.error && (
                  <IconButton aria-label={t('retry')} onClick={() => void retry(file.id)}>
                    <RotateCw size={15} />
                  </IconButton>
                )}
                {!file.checking && (
                  <IconButton
                    aria-label={t(file.complete || file.error ? 'dismiss' : 'cancelUpload')}
                    onClick={() => uppy.current?.removeFile(file.id)}
                  >
                    <X size={15} />
                  </IconButton>
                )}
              </div>
            )}
          </MotionList>
        </div>
      </MotionPresence>
    </div>
  );
}

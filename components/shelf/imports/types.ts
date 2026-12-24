import type { UploadErrorKey } from '@/lib/utils/uploadErrors';

/** Why something wasn't added: the message of the same name in the translations. */
export type ProblemCode = UploadErrorKey | 'unreadable' | 'collectionAddFailed';

/** An import pauses only by itself. The first two end by themselves too. */
export type PauseReason =
  'offline' | 'unauthorized' | 'storageFull' | 'quotaExceeded' | 'storageUnavailable';

export type ImportProgress = {
  state: 'idle' | 'running' | 'paused' | 'done';
  pause: PauseReason | null;
  /** Less than the total once done: the import was stopped. */
  total: number;
  added: number;
  existing: number;
  failed: number;
  bytesDone: number;
  bytesTotal: number;
  /** The first ones only; `failed` counts every file. An album that couldn't be filled is here too. */
  problems: { name: string; reason: ProblemCode }[];
};

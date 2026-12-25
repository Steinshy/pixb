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
  /** Albums that couldn't be filled, then the first files; `failed` counts every file. */
  problems: { name: string; reason: ProblemCode }[];
  /** Its own page is open, which already says all of this. */
  followed: boolean;
};

/** False once done when the import was stopped before its last file. */
export const allSettled = ({ added, existing, failed, total }: ImportProgress) =>
  added + existing + failed >= total;

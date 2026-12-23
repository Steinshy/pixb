import type { QuotaType } from '@/types';

export type QueueItem = {
  id: string;
  name: string;
  progress: number;
  error: string | null;
  complete: boolean;
  size: number;
  /** Being compared with the library; its upload has not started. */
  checking?: boolean;
};

export type StorageState = { quota: QuotaType | null; savedBytes: number };

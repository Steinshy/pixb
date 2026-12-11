import type { QuotaType } from '@/types';

export type QueueItem = {
  id: string;
  name: string;
  progress: number;
  error: string | null;
  complete: boolean;
  size: number;
};

export type StorageState = { quota: QuotaType | null; savedBytes: number };

import { useFormatter, useTranslations } from 'next-intl';
import { useShelfUploads } from '../ShelfUploads';

export function useStorageUsage() {
  const uploads = useShelfUploads();
  const t = useTranslations('storage');
  const format = useFormatter();
  const bytes = (value: number) => {
    const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
    const index =
      value > 0 ? Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1) : 0;
    return format.number(value / 1024 ** index, {
      style: 'unit',
      unit: units[index],
      unitDisplay: 'short',
      maximumFractionDigits: index ? 1 : 0,
    });
  };
  const quota = uploads.quota;
  const total =
    quota && !quota.unlimited && quota.total !== null && quota.total > 0 ? quota.total : null;
  const used = quota?.used ?? 0;
  const remaining = total === null ? null : Math.max(0, total - used);
  const ratio = total === null ? 0 : used / total;
  const summary =
    total === null
      ? t('unlimitedUsage', { used: bytes(used) })
      : t('usage', { used: bytes(used), total: bytes(total) });
  return { ...uploads, t, format, bytes, total, used, remaining, ratio, summary };
}

export type StorageUsage = ReturnType<typeof useStorageUsage>;

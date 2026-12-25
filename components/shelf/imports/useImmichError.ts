import { useTranslations } from 'next-intl';
import { getApiErrorMessage } from '@/lib/utils/apiErrorMessages';
import { ShelfApiError } from '../api';

const KNOWN = ['keyRefused', 'unreachable', 'unsupportedVersion', 'importRunning'] as const;

/** Why a key can't be used, in words. */
export function useImmichError() {
  const t = useTranslations('import.immich.error');
  const tc = useTranslations('common');
  return (cause: unknown): string => {
    if (cause instanceof ShelfApiError) {
      if (cause.code === 'permissionMissing') {
        const { permission } = (cause.items ?? {}) as { permission?: string[] };
        return permission ? t('permissionMissing', { name: permission[0] }) : t('keyChanged');
      }
      const known = KNOWN.find((code) => code === cause.code);
      if (known) return t(known);
    }
    return getApiErrorMessage(cause, tc, 'apiErrorRequestFailed');
  };
}

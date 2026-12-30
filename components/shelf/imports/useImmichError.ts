import { useTranslations } from 'next-intl';
import { getApiErrorMessage } from '@/lib/utils/apiErrorMessages';
import { ShelfApiError } from '../api';

const ADDRESS = ['invalidAddress', 'unreachable', 'unsupportedVersion'] as const;
const KNOWN = [...ADDRESS, 'keyRefused', 'importRunning'] as const;

/** Whether something is wrong with the Immich address, rather than with the request or its key. */
export const isAddressRefusal = (cause: unknown) =>
  cause instanceof ShelfApiError && ADDRESS.some((code) => code === cause.code);

/** Why Immich can't be used, in words. */
export function useImmichError() {
  const t = useTranslations('import.immich.error');
  const ts = useTranslations('shelf');
  const tc = useTranslations('common');
  return (cause: unknown): string => {
    if (cause instanceof ShelfApiError) {
      if (cause.code === 'permissionMissing') {
        const { permission } = (cause.items ?? {}) as { permission?: string[] };
        return permission ? t('permissionMissing', { name: permission[0] }) : t('keyChanged');
      }
      const known = KNOWN.find((code) => code === cause.code);
      if (known) return t(known, { example: ts('immichAddressPlaceholder') });
    }
    return getApiErrorMessage(cause, tc, 'apiErrorRequestFailed');
  };
}

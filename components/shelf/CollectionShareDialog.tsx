'use client';

import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import type { LibraryCollection } from '@/types/library';
import { ShareSettingsDialog } from './ShareSettingsDialog';
import { shelfApi } from './api';

export function CollectionShareDialog({
  collection,
  returnFocusRef,
  onChange,
  onClose,
}: {
  collection: LibraryCollection;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onChange: (collection: LibraryCollection) => void;
  onClose: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <ShareSettingsDialog
      settings={collection}
      failure={t('collectionShareFailed')}
      returnFocusRef={returnFocusRef}
      onClose={onClose}
      onSave={async (body) => {
        const response = await shelfApi<{ collection: LibraryCollection }>(
          `/api/v1/collections/${collection.id}/share`,
          { method: 'PATCH', body: JSON.stringify(body) },
        );
        onChange(response.collection);
        return response.collection;
      }}
    />
  );
}

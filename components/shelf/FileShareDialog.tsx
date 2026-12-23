'use client';

import { useTranslations } from 'next-intl';
import type { LibraryFile } from '@/types/library';
import { ShareSettingsDialog } from './ShareSettingsDialog';
import { shelfApi } from './api';

export function FileShareDialog({
  file,
  onChange,
  onClose,
}: {
  file: LibraryFile;
  onChange: (file: LibraryFile) => void;
  onClose: () => void;
}) {
  const t = useTranslations('shelf');
  const settings = ({ passwordProtected, expiresAt }: LibraryFile) => ({
    passwordProtected,
    expiresAt,
  });
  return (
    <ShareSettingsDialog
      settings={settings(file)}
      failure={t('fileShareFailed')}
      onClose={onClose}
      onSave={async (body) => {
        const response = await shelfApi<{ file: LibraryFile }>(`/api/v1/medias/${file.id}/share`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        onChange(response.file);
        return settings(response.file);
      }}
    />
  );
}

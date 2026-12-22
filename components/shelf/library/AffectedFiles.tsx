import { useTranslations } from 'next-intl';
import type { LibraryFile } from '@/types/library';
import { FileThumbnail } from '../FilePreview';

export function AffectedFiles({ files }: { files: LibraryFile[] }) {
  const t = useTranslations('shelf');
  const label = t('selectionFiles', { count: files.length });
  return (
    <div className="membership-files">
      <h3>{label}</h3>
      <ul tabIndex={0} aria-label={label}>
        {files.map((file) => (
          <li key={file.id}>
            <span className="membership-file-thumbnail" aria-hidden="true">
              <FileThumbnail file={file} compact />
            </span>
            <span className="membership-file-name">{file.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

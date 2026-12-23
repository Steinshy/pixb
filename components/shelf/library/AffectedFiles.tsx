import { useTranslations } from 'next-intl';
import type { LibraryFile } from '@/types/library';
import { FileThumbnail } from '../FilePreview';

export function AffectedFiles({
  files,
  heading = true,
}: {
  files: LibraryFile[];
  /** Off when the dialog's title already says how many there are. */
  heading?: boolean;
}) {
  const t = useTranslations('shelf');
  const label = t('selectionFiles', { count: files.length });
  return (
    <div className="membership-files">
      {heading && <h3>{label}</h3>}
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

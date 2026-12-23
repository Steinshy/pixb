'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowLeft, RotateCcw, Trash2 } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionGrid } from '@/components/ui/MotionGrid';
import { SelectCheckbox } from '@/components/ui/SelectCheckbox';
import { ActionButton, TextButton } from '@/components/ui/ShelfButtons';
import { DELETED_FILE_DAYS } from '@/lib/config/library';
import { DeleteNowDialog } from './library/DeleteNowDialog';
import { DeletedFileViewer } from './library/DeletedFileViewer';
import { LibraryLoadMore } from './library/LibraryLoadMore';
import { SelectionFrame } from './library/SelectionBar';
import { useDeletedFiles, type DeletedFilesChange } from './library/useDeletedFiles';
import { useErrorText } from './library/useErrorText';
import { useLibraryFeed } from './library/useLibraryFeed';
import { LibraryEmptyState } from './LibraryEmptyState';
import { MediaCard } from './MediaCard';
import { useShelfUploads } from './ShelfUploads';

export function RecentlyDeleted() {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const uploads = useShelfUploads();
  const errorText = useErrorText();
  const feed = useLibraryFeed({
    favorites: false,
    deleted: true,
    hydrated: false,
    uploads,
    errorText,
  });
  const { files, selected, setSelected, viewed, setViewed, loading, error } = feed;
  const { pending, change } = useDeletedFiles({ uploads, errorText });
  const [confirming, setConfirming] = useState(false);
  const count = selected.length;
  // Whatever a failed request left behind stays selected, ready to try again.
  async function apply(kind: DeletedFilesChange) {
    const left = await change(kind, selected);
    const done = selected.filter((id) => !left.includes(id));
    feed.setFiles((previous) => previous.filter((file) => !done.includes(file.id)));
    setSelected((previous) => previous.filter((id) => !done.includes(id)));
    return !left.length;
  }
  return (
    <>
      <section className="intro">
        <Link className="text-button" href="/collections">
          <ArrowLeft size={14} aria-hidden="true" />
          {t('collections')}
        </Link>
        <h1>{t('recentlyDeleted')}</h1>
        <p>{t('recentlyDeletedHint', { days: DELETED_FILE_DAYS })}</p>
      </section>
      <section className="library">
        <SelectionFrame
          count={count}
          onSelectLoaded={() => setSelected(files.map((file) => file.id))}
          onClear={() => setSelected([])}
        >
          <ActionButton
            disabled={uploads.readOnly}
            aria-busy={pending === 'restore' || undefined}
            onClick={() => void apply('restore')}
          >
            {pending === 'restore' ? <LoadingMark size={15} /> : <RotateCcw size={15} />}
            {t('restore')}
          </ActionButton>
          <ActionButton disabled={uploads.readOnly} onClick={() => setConfirming(true)}>
            <Trash2 size={15} />
            {tc('delete')}
          </ActionButton>
        </SelectionFrame>
        {error && (
          <p className="shelf-error" role="alert">
            {error} <TextButton onClick={uploads.refresh}>{t('retry')}</TextButton>
          </p>
        )}
        <MotionGrid
          className="gallery library-gallery"
          aria-busy={loading}
          layoutKey={files.map((file) => file.id).join(',')}
        >
          {files.map((file, index) => (
            <MediaCard
              key={file.id}
              file={file}
              priority={index < 12}
              selected={selected.includes(file.id)}
              onOpen={() => setViewed(file)}
              controls={
                <SelectCheckbox
                  aria-label={t('selectFile', { name: file.name })}
                  checked={selected.includes(file.id)}
                  onChange={(event) => {
                    const { checked } = event.target;
                    setSelected((previous) =>
                      checked ? [...previous, file.id] : previous.filter((id) => id !== file.id),
                    );
                  }}
                />
              }
            />
          ))}
          {!loading && !error && !files.length && (
            <LibraryEmptyState variant="deleted" title={t('recentlyDeletedEmpty')} />
          )}
        </MotionGrid>
        <LibraryLoadMore
          loading={loading}
          hasFiles={files.length > 0}
          more={feed.more}
          onLoadMore={() => void feed.loadMore()}
        />
      </section>
      {viewed && <DeletedFileViewer viewed={viewed} files={files} setViewed={setViewed} />}
      {confirming && (
        <DeleteNowDialog
          files={files.filter((file) => selected.includes(file.id))}
          busy={pending === 'deleteNow'}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            if (await apply('deleteNow')) setConfirming(false);
          }}
        />
      )}
    </>
  );
}

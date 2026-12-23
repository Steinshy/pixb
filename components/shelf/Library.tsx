'use client';
import { TextButton } from '@/components/ui/ShelfButtons';
import { useTranslations } from 'next-intl';
import type { InitialLibraryData } from '@/types/library';
import { LibrarySort } from './LibrarySort';
import { LibrarySearch } from './LibrarySearch';
import { LibraryUploadCard } from './LibraryUploadCard';
import { useMobileLayout } from '@/lib/hooks/useMobileLayout';
import { CollectionShareDialog } from './CollectionShareDialog';
import { FileShareDialog } from './FileShareDialog';
import { CollectionTools } from './library/CollectionTools';
import { LibraryActionDialog } from './library/LibraryActionDialog';
import { LibraryFilters } from './library/LibraryFilters';
import { LibraryGallery } from './library/LibraryGallery';
import { LibraryIntro } from './library/LibraryIntro';
import { LibraryLoadMore } from './library/LibraryLoadMore';
import { LibraryMonths } from './library/LibraryMonths';
import { LibraryViewer } from './library/LibraryViewer';
import { SelectionBar } from './library/SelectionBar';
import { useLibrary } from './library/useLibrary';

export function Library({
  favorites = false,
  collectionId,
  initialData,
}: {
  favorites?: boolean;
  collectionId?: string;
  initialData?: InitialLibraryData;
}) {
  const t = useTranslations('shelf');
  const mobile = useMobileLayout();
  const { uploads, feed, sharing, fileActions, downloads, dialog, shareTrigger, sharingFilter } =
    useLibrary({ favorites, collectionId, initialData });
  const {
    files,
    query,
    setQuery,
    search,
    setSearch,
    type,
    setType,
    sharedOnly,
    setSharedOnly,
    order,
    setOrder,
    month,
    setMonth,
    total,
    more,
    loading,
    error,
    selected,
    setSelected,
    viewed,
    setViewed,
  } = feed;
  const { activeCollection, collectionSharingOperation, shareOpen, setShareOpen } = sharing;
  const { busy } = fileActions;
  const { action, openAction } = dialog;
  const filtered = Boolean(query.trim() || search.trim() || type !== 'all' || month);
  return (
    <>
      <LibraryIntro
        favorites={favorites}
        collectionId={collectionId}
        activeCollection={activeCollection}
      />
      <section className="library">
        <div className="library-heading">
          <LibrarySearch value={query} onChange={setQuery} />
          <div className="sort">
            {!loading && !error && total > 0 && <span>{t('count', { count: total })}</span>}
            {(total > 0 || month) && (
              <LibraryMonths filters={feed.filters} value={month} onChange={setMonth} />
            )}
            <LibrarySort value={order} onChange={setOrder} />
          </div>
        </div>
        <div className="library-heading">
          <LibraryFilters
            type={type}
            onType={setType}
            sharedOnly={sharedOnly}
            onSharedOnly={setSharedOnly}
            sharingFilter={sharingFilter}
          />
          {collectionId && (
            <CollectionTools
              shared={Boolean(activeCollection?.shared)}
              busy={Boolean(collectionSharingOperation)}
              deleteLocked={uploads.readOnly}
              empty={!activeCollection?.count}
              downloading={downloads.preparing === 'collection'}
              triggerRef={shareTrigger}
              onCopy={() => void sharing.copyCollectionShare()}
              onSettings={() => setShareOpen(true)}
              onStop={() => void sharing.stopCollectionSharing()}
              onDownload={() => void downloads.downloadCollection(collectionId)}
              onEdit={() => openAction('editCollection')}
              onDelete={() => openAction('deleteCollection')}
            />
          )}
        </div>
        <LibraryUploadCard collectionId={collectionId} />
        <SelectionBar
          count={selected.length}
          deleteLocked={uploads.readOnly}
          downloading={downloads.preparing === 'selection'}
          onDownload={() => void downloads.downloadSelection(selected)}
          onSelectLoaded={() => setSelected(files.map((f) => f.id))}
          onOrganize={() => {
            setViewed(null);
            openAction('organize');
          }}
          onDelete={() => {
            setViewed(null);
            openAction('delete');
          }}
          onClear={() => setSelected([])}
        />
        {error && (
          <p className="shelf-error" role="alert">
            {error} <TextButton onClick={uploads.refresh}>{t('retry')}</TextButton>
          </p>
        )}
        <LibraryGallery
          files={files}
          selected={selected}
          onSelect={(file, checked) =>
            setSelected((previous) =>
              checked ? [...previous, file.id] : previous.filter((id) => id !== file.id),
            )
          }
          onOpen={setViewed}
          onFavorite={(file) => void fileActions.favorite(file)}
          loading={loading}
          error={error}
          favorites={favorites}
          collectionId={collectionId}
          sharedOnly={sharedOnly}
          filtered={filtered}
          search={search}
          type={type}
          uploads={!uploads.readOnly}
          onReset={() => {
            setQuery('');
            setSearch('');
            setType('all');
            setSharedOnly(false);
            setMonth(null);
          }}
        />
        <LibraryLoadMore
          loading={loading}
          hasFiles={files.length > 0}
          more={more}
          onLoadMore={() => void feed.loadMore()}
        />
      </section>
      {viewed && (
        <LibraryViewer
          viewed={viewed}
          setViewed={setViewed}
          files={files}
          mobile={mobile}
          action={action}
          busy={busy}
          deleteLocked={uploads.readOnly}
          sharingOperation={fileActions.sharingOperation}
          savingCover={fileActions.savingCover}
          coverTarget={fileActions.coverTarget}
          onFavorite={(file) => void fileActions.favorite(file)}
          onCopy={(file) => void fileActions.copy(file)}
          onRevoke={(file) => void fileActions.revoke(file)}
          onToggleCover={() => void fileActions.toggleCover()}
          onAction={openAction}
        />
      )}
      {action === 'share'
        ? viewed && (
            <FileShareDialog file={viewed} onChange={feed.replace} onClose={dialog.closeAction} />
          )
        : action && (
            <LibraryActionDialog
              dialog={dialog}
              busy={busy}
              collectionTitle={activeCollection?.name}
            />
          )}
      {shareOpen && activeCollection && (
        <CollectionShareDialog
          collection={activeCollection}
          returnFocusRef={shareTrigger}
          onChange={sharing.replaceCollection}
          onClose={() => setShareOpen(false)}
        />
      )}
    </>
  );
}

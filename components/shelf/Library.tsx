'use client';
import { TextButton } from '@/components/ui/ShelfButtons';
import { useTranslations } from 'next-intl';
import type { InitialLibraryData } from '@/types/library';
import { COLLECTION_ORDERS, DATE_ORDERS, LibrarySort } from './LibrarySort';
import { LibrarySearch } from './LibrarySearch';
import { LibraryUploadCard } from './LibraryUploadCard';
import { useMobileLayout } from '@/lib/hooks/useMobileLayout';
import { CollectionTools } from './library/CollectionTools';
import { LibraryDialogs } from './library/LibraryDialogs';
import { LibraryFilters } from './library/LibraryFilters';
import { LibraryGallery } from './library/LibraryGallery';
import { LibraryIntro } from './library/LibraryIntro';
import { LibraryLoadMore } from './library/LibraryLoadMore';
import { LibraryMonths } from './library/LibraryMonths';
import { LibraryViewer } from './library/LibraryViewer';
import { TileDrag } from './library/TileDrag';
import { SelectionBar } from './library/SelectionBar';
import { useLibrary } from './library/useLibrary';
import { SlideshowButton } from './slideshow/SlideshowButton';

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
  const library = useLibrary({ favorites, collectionId, initialData });
  const { uploads, feed, sharing, fileActions, arrange, downloads, dialog } = library;
  const { shareTrigger, sharingFilter } = library;
  const {
    files,
    query,
    setQuery,
    search,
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
  const { activeCollection, collectionSharingOperation, setShareOpen } = sharing;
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
            {/* A collection's own order has no months to go to. */}
            {order !== 'custom' && (total > 0 || month) && (
              <LibraryMonths filters={feed.filters} value={month} onChange={setMonth} />
            )}
            <LibrarySort
              orders={collectionId ? COLLECTION_ORDERS : DATE_ORDERS}
              value={order}
              onChange={(next) => {
                // A place in the collection's own order can't be chosen in another one.
                arrange.cancel();
                setOrder(next);
              }}
              onReset={feed.arranged ? () => arrange.setConfirming(true) : undefined}
            />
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
            >
              <SlideshowButton
                iconOnly
                source={{
                  files,
                  hasMore: more,
                  loading,
                  failed: Boolean(error),
                  onLoadMore: () => void feed.loadMore(),
                }}
              />
            </CollectionTools>
          )}
        </div>
        <LibraryUploadCard collectionId={collectionId} />
        <SelectionBar library={library} collectionId={collectionId} />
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
          onOpen={arrange.moving ? (file) => void arrange.place({ before: file.id }) : setViewed}
          moving={arrange.moving}
          months={order !== 'custom'}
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
          onReset={feed.clearFilters}
        >
          {/* With files left out of the list, a place between two of them would be a guess. */}
          {collectionId && order === 'custom' && !filtered && !sharedOnly && !arrange.moving && (
            <TileDrag files={files} selected={selected} more={more} onMove={arrange.drop} />
          )}
        </LibraryGallery>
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
      <LibraryDialogs library={library} />
    </>
  );
}

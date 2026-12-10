'use client';

import { useTranslations } from 'next-intl';
import { Layers, Plus, Search, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button, Input } from '@/components/ui/primitives';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { LoadingState } from '@/components/ui/LoadingState';
import { ActionButton, TextButton } from '@/components/ui/ShelfButtons';
import { useCollectionPages } from '@/lib/hooks/useCollectionPages';
import { MotionList } from '@/components/ui/MotionPresence';
import type { LibraryCollection, LibraryFile } from '@/types/library';
import { FileIcon, PreviewThumbnail } from './FilePreview';

function CollectionThumbnail({ collection }: { collection: LibraryCollection }) {
  const preview = collection.previews?.[0];
  return (
    <span className="membership-collection-thumbnail" aria-hidden="true">
      {preview?.thumbnail ? (
        <PreviewThumbnail
          src={preview.thumbnail}
          fallback={<FileIcon kind={preview.kind} size={22} />}
        />
      ) : preview ? (
        <FileIcon kind={preview.kind} size={22} />
      ) : (
        <Layers size={22} strokeWidth={1.5} />
      )}
    </span>
  );
}

export function CollectionRowContent({ collection }: { collection: LibraryCollection }) {
  return (
    <>
      <CollectionThumbnail collection={collection} />
      <span className="membership-collection-name" title={collection.name}>
        {collection.name}
      </span>
    </>
  );
}

export function CollectionMembershipList({
  files,
  busy,
  pending,
  revision,
  emptyState,
  onMembership,
}: {
  files: LibraryFile[];
  busy: boolean;
  pending: string | null;
  revision: number;
  // Shown only when the owner has no collections at all (never for a failed load or a search).
  emptyState: ReactNode;
  onMembership: (id: string, add: boolean) => Promise<void>;
}) {
  const t = useTranslations('shelf');
  const [query, setQuery] = useState('');
  const pages = useCollectionPages({ query, revision });
  const visibleResults = pages.collections;
  // A refresh here means a first collection was just created: never offer to create it again.
  if (pages.empty) return pages.refreshing ? <LoadingState variant="inline" /> : <>{emptyState}</>;
  // Until the first page answers, show only the loader: the search field must not take focus
  // and then disappear if the owner turns out to have no collections.
  if (pages.loading && !visibleResults.length) return <LoadingState variant="inline" />;

  return (
    <div className="membership-collections">
      <Input
        type="search"
        aria-label={t('searchCollectionsLabel')}
        placeholder={t('searchCollections')}
        value={query}
        isDisabled={busy}
        startContent={<Search size={16} aria-hidden="true" />}
        onValueChange={setQuery}
      />
      <div className="membership-collections-list" role="list" aria-label={t('collections')}>
        {visibleResults.length ? (
          <MotionList items={visibleResults} getKey={(collection) => collection.id}>
            {(collection) => {
              const allIn =
                files.length > 0 && files.every((file) => file.collections.includes(collection.id));
              const anyIn = files.some((file) => file.collections.includes(collection.id));
              const adding = pending === `${collection.id}:true`;
              const removing = pending === `${collection.id}:false`;
              return (
                <div className="membership-row" role="listitem">
                  <CollectionRowContent collection={collection} />
                  <div className="membership-row-actions">
                    {!allIn && (
                      <Button
                        startContent={adding ? <LoadingMark size={18} /> : <Plus size={13} />}
                        isDisabled={busy}
                        onPress={() => void onMembership(collection.id, true)}
                      >
                        {t('add')}
                      </Button>
                    )}
                    {anyIn &&
                      (allIn ? (
                        <Button
                          aria-label={t('removeFromCollection')}
                          startContent={removing ? <LoadingMark size={18} /> : <X size={15} />}
                          isDisabled={busy}
                          onPress={() => void onMembership(collection.id, false)}
                        >
                          {t('membershipRemove')}
                        </Button>
                      ) : (
                        <Button
                          isIconOnly
                          aria-label={t('removeFromCollection')}
                          isLoading={removing}
                          isDisabled={busy}
                          onPress={() => void onMembership(collection.id, false)}
                        >
                          <X size={18} />
                        </Button>
                      ))}
                  </div>
                </div>
              );
            }}
          </MotionList>
        ) : (
          !pages.failed && (
            <p className="membership-collections-empty">{t('noCollectionMatches')}</p>
          )
        )}
        {pages.failed ? (
          <p role="alert" className="membership-collections-more">
            {t('requestFailed')} <TextButton onClick={pages.retry}>{t('retry')}</TextButton>
          </p>
        ) : (
          pages.hasMore &&
          !pages.refreshing && (
            <div className="membership-collections-more">
              <ActionButton
                disabled={pages.loadingMore}
                aria-busy={pages.loadingMore || undefined}
                onClick={() => void pages.loadMore()}
              >
                {pages.loadingMore && <LoadingMark size={16} />}
                {t('loadMore')}
              </ActionButton>
            </div>
          )
        )}
      </div>
    </div>
  );
}

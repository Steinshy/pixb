'use client';
import { LoadingState } from '@/components/ui/LoadingState';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { CollectionCover } from './CollectionCover';
import { FormError } from '@/components/ui/FormError';
import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Link2, Plus } from 'lucide-react';
import { shelfApi, ShelfApiError } from './api';
import { Dialog } from './Dialog';
import { Button, Input } from '@/components/ui/primitives';
import { RecentlyDeletedLink } from './library/RecentlyDeletedLink';
import { LibraryEmptyState } from './LibraryEmptyState';
import { LibrarySearch } from './LibrarySearch';
import { DATE_ORDERS } from '@/lib/utils/libraryOrder';
import { LibrarySort } from './LibrarySort';
import { LoadError } from './LoadError';
import { MotionGrid } from '@/components/ui/MotionGrid';
import { useShelfUploads } from './ShelfUploads';
import type { CollectionPage } from '@/types/library';
import { COLLECTION_NAME_MAX_LENGTH } from '@/lib/config/library';
import { useCollectionPages, type CollectionOrder } from '@/lib/hooks/useCollectionPages';
import { ActionButton, TextButton } from '@/components/ui/ShelfButtons';

export function Collections({ initialCollections }: { initialCollections?: CollectionPage } = {}) {
  const tc = useTranslations('common');
  const t = useTranslations('shelf'),
    { revision, refresh, notify } = useShelfUploads();
  const [query, setQuery] = useState(''),
    [order, setOrder] = useState<CollectionOrder>('newest'),
    [open, setOpen] = useState(false),
    [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pages = useCollectionPages({ query, order, revision, initial: initialCollections });
  const results = pages.collections;
  const loading = pages.loading;
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await shelfApi('/api/v1/collections', { method: 'POST', body: JSON.stringify({ name }) });
      setOpen(false);
      setName('');
      refresh();
      notify(t('collectionCreated'));
    } catch (e) {
      setError(
        t(
          e instanceof ShelfApiError && e.code === 'invalidName'
            ? 'invalidCollectionName'
            : 'requestFailed',
          { max: COLLECTION_NAME_MAX_LENGTH },
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  const noMatches = pages.searching && !loading && !pages.failed && results.length === 0;

  return (
    <>
      <section className="intro">
        <div className="intro-title">
          <h1>{t('collections')}</h1>
          <div className="collections-intro-actions">
            <RecentlyDeletedLink count={pages.deletedFiles} />
            <ActionButton primary className="new-collection-button" onClick={() => setOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              <span>{t('newCollection')}</span>
            </ActionButton>
          </div>
        </div>
        <p>{t('collectionsIntro')}</p>
      </section>
      <div className="library-heading collection-controls">
        <LibrarySearch scope="collections" value={query} onChange={setQuery} />
        <div className="sort">
          {!loading && !pages.failed && pages.total > 0 && (
            <span>{t('collectionCount', { count: pages.total })}</span>
          )}
          <LibrarySort scope="collections" orders={DATE_ORDERS} value={order} onChange={setOrder} />
        </div>
      </div>
      <LoadError message={pages.failed && !open ? t('loadFailed') : ''} onRetry={pages.retry} />
      {loading ? (
        <LoadingState variant="page" />
      ) : (
        <MotionGrid
          className="gallery collection-gallery"
          layoutKey={results.map((item) => item.id).join(',')}
        >
          {results.map((c, index) => (
            <Link
              className="collection-card"
              href={`/collections/${c.id}`}
              key={c.id}
              data-motion-key={c.id}
            >
              <CollectionCover previews={c.previews} priority={index < 6} />
              <div className="collection-info">
                <h2 title={c.name}>{c.name}</h2>
                <p>
                  <span>{t('collectionFileCount', { count: c.count })}</span>
                  {c.shared && (
                    <span className="collection-shared-label">
                      <Link2 size={12} aria-hidden="true" />
                      {t('sharedCollection')}
                    </span>
                  )}
                </p>
              </div>
            </Link>
          ))}
        </MotionGrid>
      )}
      {pages.refreshing && <LoadingState variant="inline" />}
      {!loading && pages.hasMore && !pages.failed && (
        <div className="load-more">
          <ActionButton
            disabled={pages.loadingMore}
            aria-busy={pages.loadingMore || undefined}
            onClick={() => void pages.loadMore()}
          >
            {pages.loadingMore && <LoadingMark size={18} />}
            {t('loadMore')}
          </ActionButton>
        </div>
      )}
      {!loading && !pages.failed && !results.length && (
        <LibraryEmptyState
          variant={noMatches ? 'search' : 'collection'}
          title={t(noMatches ? 'noCollectionMatches' : 'noCollections')}
          description={t(noMatches ? 'noCollectionMatchesHint' : 'emptyCollectionsHint')}
        >
          {noMatches ? (
            <TextButton onClick={() => setQuery('')}>{t('clearSearch')}</TextButton>
          ) : (
            <TextButton className="new-collection-button" onClick={() => setOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              <span>{t('newCollection')}</span>
            </TextButton>
          )}
        </LibraryEmptyState>
      )}
      {open && (
        <Dialog
          mobilePresentation="sheet"
          canClose={!busy}
          title={t('newCollection')}
          // Dialog withholds onClose while canClose is false.
          onClose={() => setOpen(false)}
        >
          <form className="shelf-form dialog-layout-body" onSubmit={create}>
            <div className="dialog-scroll-body">
              {error && <FormError message={error} />}
              <Input
                label={t('collectionName')}
                autoComplete="off"
                required
                maxLength={COLLECTION_NAME_MAX_LENGTH}
                description={t('collectionNameLength', {
                  count: name.length,
                  max: COLLECTION_NAME_MAX_LENGTH,
                })}
                value={name}
                onValueChange={setName}
              />
            </div>
            <div className="dialog-actions">
              <Button isDisabled={busy} onPress={() => setOpen(false)}>
                {tc('cancel')}
              </Button>
              <ActionButton
                primary
                type="submit"
                disabled={busy || !name.trim() || name.length > COLLECTION_NAME_MAX_LENGTH}
                aria-busy={busy || undefined}
              >
                {busy && <LoadingMark size={18} />}
                {t('create')}
              </ActionButton>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

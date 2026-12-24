'use client';
/* eslint-disable @next/next/no-img-element -- Collection-scoped media requires the visitor cookie. */

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine } from 'lucide-react';
import type { PublicCollection, PublicCollectionFile } from '@/types/library';
import { useMobileLayout } from '@/lib/hooks/useMobileLayout';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { MotionGrid } from '@/components/ui/MotionGrid';
import { Brand } from './Brand';
import { ThemeToggle } from './AppearanceControls';
import { SharedFooter } from './SharedFooter';
import { LibraryEmptyState } from './LibraryEmptyState';
import { MediaCard } from './MediaCard';
import { DesktopMediaViewer } from './ViewerMedia';
import { RecipientDownloadAll } from './RecipientDownloadAll';
import { MobileLibraryViewer } from './MobileLibraryViewer';
import { SlideshowButton } from './slideshow/SlideshowButton';

type ItemsResponse = {
  files: PublicCollectionFile[];
  count: number;
  nextCursor: string | null;
  hasMore: boolean;
};

export function RecipientCollection({ collection }: { collection: PublicCollection }) {
  const t = useTranslations('shelf');
  const mobile = useMobileLayout();
  const [files, setFiles] = useState(collection.files);
  const [count, setCount] = useState(collection.count);
  const [nextCursor, setNextCursor] = useState(collection.nextCursor);
  const [hasMore, setHasMore] = useState(collection.hasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const file = selected === null ? null : files[selected] || null;

  useEffect(() => {
    if (selected === null) return;
    const navigate = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'ArrowLeft' && selected > 0) {
        event.preventDefault();
        setSelected(selected - 1);
      }
      if (event.key === 'ArrowRight' && (selected < files.length - 1 || hasMore)) {
        event.preventDefault();
        void move(1);
      }
    };
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, [files.length, hasMore, selected]);

  async function loadMore(): Promise<PublicCollectionFile[] | null> {
    if (loadingMoreRef.current || !hasMore) return null;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadError(false);
    try {
      const query = nextCursor ? `?cursor=${encodeURIComponent(nextCursor)}` : '';
      const response = await fetch(`/c/${encodeURIComponent(collection.uid)}/items${query}`);
      if (!response.ok) throw new Error('Could not load collection items');
      const next = (await response.json()) as ItemsResponse;
      const known = new Set(files.map((item) => item.id));
      const merged = [...files, ...next.files.filter((item) => !known.has(item.id))];
      setFiles(merged);
      setCount(next.count);
      setNextCursor(next.nextCursor);
      setHasMore(next.hasMore);
      return merged;
    } catch {
      setLoadError(true);
      return null;
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  async function move(direction: -1 | 1) {
    if (selected === null) return;
    if (direction === 1 && selected === files.length - 1 && hasMore) {
      const loaded = await loadMore();
      if (loaded && loaded.length > files.length) setSelected(selected + 1);
      return;
    }
    setSelected(Math.max(0, Math.min(files.length - 1, selected + direction)));
  }

  return (
    <div className="recipient recipient-collection">
      <header>
        <Brand />
        <ThemeToggle />
      </header>
      <main>
        {collection.cover && (
          <div className="recipient-collection-cover">
            <img src={collection.cover} alt="" />
          </div>
        )}
        <section className="recipient-collection-heading">
          <h1>{collection.name}</h1>
          {collection.description && (
            <p className="recipient-collection-description">{collection.description}</p>
          )}
          {count > 0 && <p>{t('collectionFileCount', { count })}</p>}
          {count > 0 && (
            <div className="recipient-collection-actions">
              {collection.allowDownload && <RecipientDownloadAll uid={collection.uid} />}
              <SlideshowButton
                source={{
                  files,
                  hasMore,
                  loading: loadingMore,
                  failed: loadError,
                  onLoadMore: () => void loadMore(),
                }}
              />
            </div>
          )}
        </section>
        {files.length ? (
          <MotionGrid
            className="gallery library-gallery"
            layoutKey={files.map((item) => item.id).join(',')}
          >
            {files.map((item, index) => (
              <MediaCard
                key={item.id}
                file={item}
                priority={index < 12}
                onOpen={() => setSelected(index)}
              />
            ))}
          </MotionGrid>
        ) : (
          <LibraryEmptyState variant="collection" title={t('collectionShareEmptyTitle')} />
        )}
        {(hasMore || loadError) && (
          <div className="recipient-collection-more">
            {loadError && <p role="alert">{t('requestFailed')}</p>}
            <ActionButton
              disabled={loadingMore}
              aria-busy={loadingMore || undefined}
              onClick={() => void loadMore()}
            >
              {loadingMore && <LoadingMark size={18} />}
              {t(loadError ? 'retry' : 'loadMore')}
            </ActionButton>
          </div>
        )}
      </main>
      <SharedFooter />
      {file &&
        selected !== null &&
        (mobile ? (
          <MobileLibraryViewer
            file={file}
            previousFile={selected > 0 ? files[selected - 1] : undefined}
            nextFile={selected < files.length - 1 ? files[selected + 1] : undefined}
            position={selected + 1}
            total={count}
            busy={loadingMore}
            canNavigatePrevious={selected > 0}
            canNavigateNext={selected < files.length - 1 || hasMore}
            loadingNext={loadingMore}
            onClose={() => setSelected(null)}
            onNavigate={(direction) => void move(direction)}
          />
        ) : (
          <DesktopMediaViewer
            file={file}
            position={selected + 1}
            total={count}
            canNavigatePrevious={selected > 0}
            canNavigateNext={selected < files.length - 1 || hasMore}
            loadingNext={loadingMore}
            onClose={() => setSelected(null)}
            onNavigate={(direction) => void move(direction)}
            actions={
              file.links.download && (
                <a className="button primary-button" href={file.links.download}>
                  <ArrowDownToLine size={16} />
                  {t('download')}
                </a>
              )
            }
          />
        ))}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { InitialLibraryData, LibraryCollection } from '@/types/library';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import type { CopyText } from './useCopyText';
import type { ErrorText } from './useErrorText';

type Uploads = ReturnType<typeof useShelfUploads>;

// The open collection's details and its share link.
export function useCollectionSharing({
  collectionId,
  initialData,
  hydrated,
  uploads,
  errorText,
  copyText,
}: {
  collectionId?: string;
  initialData?: InitialLibraryData;
  hydrated: boolean;
  uploads: Uploads;
  errorText: ErrorText;
  copyText: CopyText;
}) {
  const t = useTranslations('shelf');
  const [collection, setCollection] = useState<LibraryCollection | undefined>(
      initialData?.collection,
    ),
    [collectionSharingOperation, setCollectionSharingOperation] = useState<
      'copy' | 'revoke' | null
    >(null),
    [shareOpen, setShareOpen] = useState(false);
  const initialCollections = useRef(Boolean(initialData) && hydrated);
  const initialCollectionId = useRef(collectionId);
  // A client navigation to another collection must never show the previous one's details.
  const activeCollection = collection?.id === collectionId ? collection : undefined;
  useEffect(() => {
    if (!collectionId) return;
    if (
      initialCollections.current &&
      uploads.revision === 0 &&
      collectionId === initialCollectionId.current
    )
      return;
    initialCollections.current = false;
    let live = true;
    shelfApi<{ collection: LibraryCollection }>(`/api/v1/collections/${collectionId}`)
      .then((r) => {
        if (live) setCollection(r.collection);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [collectionId, uploads.revision]);
  function replaceCollection(next: LibraryCollection) {
    setCollection((current) => (current?.id === next.id ? next : current));
  }
  async function copyCollectionShare() {
    if (!activeCollection || collectionSharingOperation) return;
    const origin = document.activeElement;
    let created = false;
    setCollectionSharingOperation('copy');
    try {
      let shareUrl = activeCollection.shareUrl
        ? new URL(activeCollection.shareUrl, window.location.href).href
        : null;
      if (!activeCollection.shared || !shareUrl) {
        const response = await shelfApi<{ collection: LibraryCollection; shareUrl: string }>(
          `/api/v1/collections/${activeCollection.id}/share`,
          { method: 'POST' },
        );
        replaceCollection(response.collection);
        shareUrl = response.shareUrl;
        created = true;
      }
      if (!shareUrl || !(await copyText(shareUrl, origin))) {
        uploads.notify(
          t(created ? 'collectionShareCreatedCopyFailed' : 'linkCopyFailed'),
          'danger',
        );
        return;
      }
      uploads.notify(t('collectionShareCopied'));
    } catch (error) {
      uploads.notify(errorText(error), 'danger');
    } finally {
      setCollectionSharingOperation(null);
    }
  }
  async function stopCollectionSharing() {
    if (!activeCollection?.shared || collectionSharingOperation) return;
    setCollectionSharingOperation('revoke');
    try {
      const response = await shelfApi<{ collection: LibraryCollection }>(
        `/api/v1/collections/${activeCollection.id}/share`,
        { method: 'DELETE' },
      );
      replaceCollection(response.collection);
      setShareOpen(false);
      uploads.notify(
        t('collectionShareStopped'),
        'success',
        t('collectionShareStoppedDescription'),
      );
    } catch (error) {
      uploads.notify(errorText(error), 'danger');
    } finally {
      setCollectionSharingOperation(null);
    }
  }
  return {
    setCollection,
    activeCollection,
    replaceCollection,
    collectionSharingOperation,
    shareOpen,
    setShareOpen,
    copyCollectionShare,
    stopCollectionSharing,
  };
}

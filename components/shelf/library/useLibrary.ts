import { useLayoutEffect, useRef } from 'react';
import type { InitialLibraryData } from '@/types/library';
import { useServerHydration } from '@/lib/hooks/useServerHydration';
import { useShelfUploads } from '../ShelfUploads';
import { useArrange } from './useArrange';
import { useCollectionSharing } from './useCollectionSharing';
import { useCopyText } from './useCopyText';
import { useDownloads } from './useDownloads';
import { useErrorText } from './useErrorText';
import { useFavoriteSelection } from './useFavoriteSelection';
import { useFileActions } from './useFileActions';
import { useLibraryDialog } from './useLibraryDialog';
import { useLibraryFeed } from './useLibraryFeed';

// Wires the feed, collection sharing, file actions and dialog hooks together.
export function useLibrary({
  favorites,
  collectionId,
  initialData,
}: {
  favorites: boolean;
  collectionId?: string;
  initialData?: InitialLibraryData;
}) {
  const uploads = useShelfUploads();
  const hydrated = useServerHydration();
  const errorText = useErrorText();
  const { copyText, restoreFocus } = useCopyText();
  const shareTrigger = useRef<HTMLButtonElement>(null);
  const sharingFilter = useRef<HTMLButtonElement>(null);
  const feed = useLibraryFeed({
    favorites,
    collectionId,
    initialData,
    hydrated,
    uploads,
    errorText,
  });
  const sharing = useCollectionSharing({
    collectionId,
    initialData,
    hydrated,
    uploads,
    errorText,
    copyText,
  });
  const fileActions = useFileActions({
    favorites,
    sharedOnly: feed.sharedOnly,
    sharingFilter,
    viewed: feed.viewed,
    activeCollection: sharing.activeCollection,
    replace: feed.replace,
    replaceCollection: sharing.replaceCollection,
    uploads,
    errorText,
    copyText,
  });
  const downloads = useDownloads({
    activeCollection: sharing.activeCollection,
    uploads,
    errorText,
  });
  const favoriteSelection = useFavoriteSelection({ favorites, feed, uploads, errorText });
  const arrange = useArrange({ collectionId, feed, uploads, errorText });
  const dialog = useLibraryDialog({
    collectionId,
    activeCollection: sharing.activeCollection,
    files: feed.files,
    setFiles: feed.setFiles,
    selected: feed.selected,
    setSelected: feed.setSelected,
    viewed: feed.viewed,
    setViewed: feed.setViewed,
    setCollection: sharing.setCollection,
    replace: feed.replace,
    matchesResult: feed.matchesResult,
    busy: fileActions.busy,
    setBusy: fileActions.setBusy,
    uploads,
    errorText,
  });
  const { busy } = fileActions;
  const { collectionSharingOperation } = sharing;
  useLayoutEffect(() => {
    if (busy || collectionSharingOperation) return;
    restoreFocus();
  }, [busy, collectionSharingOperation, restoreFocus]);
  return {
    uploads,
    feed,
    sharing,
    fileActions,
    favoriteSelection,
    arrange,
    downloads,
    dialog,
    shareTrigger,
    sharingFilter,
  };
}

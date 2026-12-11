import { useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import type { LibraryCollection, LibraryFile } from '@/types/library';
import { shelfApi } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import type { CopyText } from './useCopyText';
import type { ErrorText } from './useErrorText';

type Uploads = ReturnType<typeof useShelfUploads>;

// Favorite, share and cover actions on the open file.
export function useFileActions({
  favorites,
  sharedOnly,
  sharingFilter,
  viewed,
  activeCollection,
  replace,
  replaceCollection,
  uploads,
  errorText,
  copyText,
}: {
  favorites: boolean;
  sharedOnly: boolean;
  sharingFilter: RefObject<HTMLButtonElement | null>;
  viewed: LibraryFile | null;
  activeCollection?: LibraryCollection;
  replace: (file: LibraryFile) => void;
  replaceCollection: (collection: LibraryCollection) => void;
  uploads: Uploads;
  errorText: ErrorText;
  copyText: CopyText;
}) {
  const t = useTranslations('shelf');
  const [busy, setBusy] = useState(false),
    [savingCover, setSavingCover] = useState(false),
    [sharingOperation, setSharingOperation] = useState<'copy' | 'revoke' | null>(null);
  async function favorite(file: LibraryFile) {
    try {
      const r = await shelfApi<{ file: LibraryFile }>(`/api/v1/medias/${file.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ favorite: !file.favorite }),
      });
      replace(r.file);
      if (favorites && !r.file.favorite) uploads.refresh();
    } catch (e) {
      uploads.notify(errorText(e), 'danger');
    }
  }
  async function copy(file: LibraryFile) {
    const origin = document.activeElement;
    setBusy(true);
    setSharingOperation('copy');
    try {
      let shareUrl = new URL(file.links.share, window.location.href).href;
      if (!file.shared) {
        const r = await shelfApi<{ file: LibraryFile; shareUrl: string }>(
          `/api/v1/medias/${file.id}/share`,
          { method: 'POST' },
        );
        replace(r.file);
        shareUrl = r.shareUrl;
      }
      if (!(await copyText(shareUrl, origin))) {
        uploads.notify(t('linkCopyFailed'), 'danger');
        return;
      }
      uploads.notify(t('copied'));
    } catch (e) {
      uploads.notify(errorText(e), 'danger');
    } finally {
      setBusy(false);
      setSharingOperation(null);
    }
  }
  async function revoke(file: LibraryFile) {
    setBusy(true);
    setSharingOperation('revoke');
    try {
      const r = await shelfApi<{ file: LibraryFile }>(`/api/v1/medias/${file.id}/share`, {
        method: 'DELETE',
      });
      replace(r.file);
      uploads.notify(t('sharingStopped'));
      // Removing a result shifts server page boundaries. Reload from page one
      // so loading more cannot skip a file after revocation.
      if (sharedOnly) {
        uploads.refresh();
        sharingFilter.current?.focus();
      }
    } catch (e) {
      uploads.notify(errorText(e), 'danger');
    } finally {
      setBusy(false);
      setSharingOperation(null);
    }
  }
  // Inside a collection, a picture or video can become its cover; choosing it again returns
  // the collection to its automatic cover.
  const coverTarget =
    activeCollection && viewed && (viewed.kind === 'image' || viewed.kind === 'video')
      ? {
          collection: activeCollection,
          file: viewed,
          isCover: activeCollection.coverMediaId === viewed.id,
        }
      : null;
  async function toggleCover() {
    if (!coverTarget || busy) return;
    const { collection: target, file, isCover } = coverTarget;
    setBusy(true);
    setSavingCover(true);
    try {
      const response = await shelfApi<{ collection: LibraryCollection }>(
        `/api/v1/collections/${target.id}`,
        { method: 'PATCH', body: JSON.stringify({ coverMediaId: isCover ? null : file.id }) },
      );
      replaceCollection(response.collection);
      uploads.notify(t(isCover ? 'coverRemoved' : 'coverSet'));
    } catch (error) {
      uploads.notify(errorText(error), 'danger');
    } finally {
      setBusy(false);
      setSavingCover(false);
    }
  }
  return {
    busy,
    setBusy,
    savingCover,
    sharingOperation,
    coverTarget,
    favorite,
    copy,
    revoke,
    toggleCover,
  };
}

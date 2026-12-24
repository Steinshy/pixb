import { useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { LibraryCollection, LibraryFile } from '@/types/library';
import {
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
} from '@/lib/config/library';
import { requestBatches } from '@/lib/utils/batches';
import { shelfApi, ShelfApiError } from '../api';
import type { useShelfUploads } from '../ShelfUploads';
import { useDeletedFiles } from './useDeletedFiles';
import type { ErrorText } from './useErrorText';

type Uploads = ReturnType<typeof useShelfUploads>;
export type FileAction = 'rename' | 'organize' | 'date' | 'share' | 'delete';
export type LibraryAction = FileAction | 'editCollection' | 'deleteCollection' | null;

// The rename, delete, organize and collection-edit dialog and what it does to the loaded files.
export function useLibraryDialog({
  collectionId,
  activeCollection,
  files,
  setFiles,
  selected,
  setSelected,
  viewed,
  setViewed,
  setCollection,
  replace,
  matchesResult,
  busy,
  setBusy,
  uploads,
  errorText,
}: {
  collectionId?: string;
  activeCollection?: LibraryCollection;
  files: LibraryFile[];
  setFiles: Dispatch<SetStateAction<LibraryFile[]>>;
  selected: string[];
  setSelected: Dispatch<SetStateAction<string[]>>;
  viewed: LibraryFile | null;
  setViewed: Dispatch<SetStateAction<LibraryFile | null>>;
  setCollection: Dispatch<SetStateAction<LibraryCollection | undefined>>;
  replace: (file: LibraryFile) => void;
  matchesResult: (file: LibraryFile) => boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  uploads: Uploads;
  errorText: ErrorText;
}) {
  const t = useTranslations('shelf');
  const router = useRouter();
  const { change } = useDeletedFiles({ uploads, errorText });
  // Everything this dialog deleted, across retries, so Undo brings all of it back.
  const deleted = useRef<string[]>([]);
  const [membershipRevision, setMembershipRevision] = useState(0),
    [membershipPending, setMembershipPending] = useState<string | null>(null),
    // What delete, organize and change date act on, taken when they open: the library can refresh behind them.
    [chosen, setChosen] = useState<LibraryFile[]>([]),
    [action, setAction] = useState<LibraryAction>(null),
    [name, setName] = useState(''),
    [collectionDescription, setCollectionDescription] = useState(''),
    [collectionName, setCollectionName] = useState(''),
    [actionError, setActionError] = useState('');
  const targetFiles =
    action === 'delete' || action === 'organize' || action === 'date'
      ? chosen
      : viewed
        ? [viewed]
        : files.filter((f) => selected.includes(f.id));
  const targets = targetFiles.map((file) => file.id);
  function openAction(next: LibraryAction) {
    setChosen(targetFiles);
    deleted.current = [];
    setActionError('');
    setCollectionName('');
    setName(next === 'editCollection' ? activeCollection?.name || '' : viewed?.name || '');
    setCollectionDescription(next === 'editCollection' ? activeCollection?.description || '' : '');
    setAction(next);
  }
  function closeAction() {
    // The dialog and its close buttons are disabled while busy.
    setAction(null);
    if (
      action === 'organize' &&
      collectionId &&
      targetFiles.some((file) => !file.collections.includes(collectionId))
    ) {
      if (viewed) setViewed(null);
      uploads.refresh();
    }
  }
  async function perform(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setActionError('');
    try {
      if (action === 'rename' && viewed) {
        const { file } = await shelfApi<{ file: LibraryFile }>(`/api/v1/medias/${viewed.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        });
        replace(file);
        if (!matchesResult(file)) uploads.refresh();
      }
      if (action === 'delete') {
        for (const ids of requestBatches(targets)) {
          await shelfApi('/api/v1/medias', { method: 'DELETE', body: JSON.stringify({ ids }) });
          deleted.current.push(...ids);
          const gone = new Set(ids);
          setFiles((prev) => prev.filter((file) => !gone.has(file.id)));
          setChosen((prev) => prev.filter((file) => !gone.has(file.id)));
          setSelected((prev) => prev.filter((id) => !gone.has(id)));
          setViewed((prev) => (prev && gone.has(prev.id) ? null : prev));
        }
        setViewed(null);
        setSelected([]);
        uploads.refresh();
        const ids = deleted.current;
        uploads.notify(t('removed', { count: ids.length }), 'success', undefined, {
          label: t('undo'),
          onPress: () => void change('restore', ids),
        });
      }
      if (action === 'editCollection' && collectionId) {
        const { collection } = await shelfApi<{
          collection: Pick<LibraryCollection, 'id' | 'name' | 'description'>;
        }>(`/api/v1/collections/${collectionId}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, description: collectionDescription }),
        });
        setCollection((current) =>
          current?.id === collection.id ? { ...current, ...collection } : current,
        );
        uploads.refresh();
      }
      if (action === 'deleteCollection' && collectionId) {
        await shelfApi(`/api/v1/collections/${collectionId}`, { method: 'DELETE' });
        router.push('/collections');
        return;
      }
      setAction(null);
    } catch (e) {
      setActionError(
        action === 'editCollection' && e instanceof ShelfApiError && e.code === 'invalidName'
          ? t('invalidCollectionName', { max: COLLECTION_NAME_MAX_LENGTH })
          : action === 'editCollection' && e instanceof ShelfApiError && e.code === 'invalidInput'
            ? t('invalidCollectionDescription', { max: COLLECTION_DESCRIPTION_MAX_LENGTH })
            : errorText(e),
      );
      if (action === 'delete') uploads.refresh();
    } finally {
      setBusy(false);
    }
  }
  async function membership(id: string, add: boolean) {
    setBusy(true);
    setMembershipPending(`${id}:${add}`);
    setActionError('');
    try {
      for (const ids of requestBatches(targets)) {
        await shelfApi(`/api/v1/collections/${id}/members`, {
          method: add ? 'POST' : 'DELETE',
          body: JSON.stringify({ ids }),
        });
        const change = (f: LibraryFile) =>
          ids.includes(f.id)
            ? {
                ...f,
                collections: add
                  ? [...new Set([...f.collections, id])]
                  : f.collections.filter((c) => c !== id),
              }
            : f;
        // Shown as each part is done: if a later one fails, what was saved stays visible.
        setFiles((prev) => prev.map(change));
        setChosen((prev) => prev.map(change));
        setViewed((prev) => (prev ? change(prev) : prev));
      }
      uploads.notify(t('collectionUpdated'));
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
      setMembershipPending(null);
    }
  }
  async function createMembershipCollection(e: FormEvent) {
    e.preventDefault();
    if (busy || !collectionName.trim() || collectionName.length > COLLECTION_NAME_MAX_LENGTH)
      return;
    setBusy(true);
    setActionError('');
    try {
      const { collection } = await shelfApi<{ collection: LibraryCollection }>(
        '/api/v1/collections',
        { method: 'POST', body: JSON.stringify({ name: collectionName }) },
      );
      setMembershipRevision((revision) => revision + 1);
      setCollectionName('');
      await membership(collection.id, true);
    } catch (e) {
      setActionError(
        e instanceof ShelfApiError && e.code === 'invalidName'
          ? t('invalidCollectionName', { max: COLLECTION_NAME_MAX_LENGTH })
          : errorText(e),
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    action,
    name,
    setName,
    collectionDescription,
    setCollectionDescription,
    collectionName,
    setCollectionName,
    actionError,
    membershipPending,
    membershipRevision,
    targets,
    targetFiles,
    openAction,
    closeAction,
    perform,
    membership,
    createMembershipCollection,
  };
}

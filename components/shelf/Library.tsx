'use client';
import { FormError } from '@/components/ui/FormError';
import { LoadingState } from '@/components/ui/LoadingState';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { MotionGrid } from '@/components/ui/MotionGrid';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  ImageMinus,
  ImagePlus,
  Layers,
  Trash2,
  X,
  ArrowDownToLine,
  Pencil,
  Link2,
  Link2Off,
} from 'lucide-react';
import type {
  LibraryFile,
  LibraryCollection,
  LibraryPage,
  InitialLibraryData,
} from '@/types/library';
import { shelfApi, ShelfApiError } from './api';
import { Dialog } from './Dialog';
import { Button, Input } from '@/components/ui/primitives';
import { Textarea } from '@/components/ui/Textarea';
import { IconButton, TextButton } from '@/components/ui/ShelfButtons';
import { LibrarySort } from './LibrarySort';
import { LibrarySearch } from './LibrarySearch';
import { LibraryEmptyState } from './LibraryEmptyState';
import { LibraryUploadCard } from './LibraryUploadCard';
import { FileThumbnail } from './FilePreview';
import { MediaCard } from './MediaCard';
import { DesktopMediaViewer } from './ViewerMedia';
import { MobileLibraryViewer } from './MobileLibraryViewer';
import { useMobileLayout } from '@/lib/hooks/useMobileLayout';
import { useServerHydration } from '@/lib/hooks/useServerHydration';
import { LiquidHeart } from './LiquidHeart';
import { useShelfUploads } from './ShelfUploads';
import {
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
} from '@/lib/config/library';
import { CollectionShareDialog } from './CollectionShareDialog';
import { CollectionShareMenu } from './CollectionShareMenu';
import { CollectionMembershipList } from './CollectionMembershipList';
import { interactionAt, returnFocus, type Interaction } from '@/lib/utils/focusReturn';
type Action = 'rename' | 'delete' | 'organize' | 'editCollection' | 'deleteCollection' | null;

function AffectedFiles({ files }: { files: LibraryFile[] }) {
  const t = useTranslations('shelf');
  const label = t('selectionFiles', { count: files.length });
  return (
    <div className="membership-files">
      <h3>{label}</h3>
      <ul tabIndex={0} aria-label={label}>
        {files.map((file) => (
          <li key={file.id}>
            <span className="membership-file-thumbnail" aria-hidden="true">
              <FileThumbnail file={file} />
            </span>
            <span className="membership-file-name">{file.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Library({
  favorites = false,
  collectionId,
  initialData,
}: {
  favorites?: boolean;
  collectionId?: string;
  initialData?: InitialLibraryData;
}) {
  const t = useTranslations('shelf'),
    uploads = useShelfUploads();
  const tc = useTranslations('common');
  const router = useRouter();
  const mobile = useMobileLayout();
  const serverHydration = useServerHydration();
  const [files, setFiles] = useState<LibraryFile[]>(initialData?.page.files ?? []),
    [collection, setCollection] = useState<LibraryCollection | undefined>(initialData?.collection),
    [membershipRevision, setMembershipRevision] = useState(0),
    [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [sharedOnly, setSharedOnly] = useState(false),
    [order, setOrder] = useState<'newest' | 'oldest'>('newest'),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(initialData?.page.total ?? 0),
    [more, setMore] = useState(initialData?.page.hasMore ?? false),
    [loading, setLoading] = useState(!initialData),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [savingCover, setSavingCover] = useState(false),
    [sharingOperation, setSharingOperation] = useState<'copy' | 'revoke' | null>(null),
    [collectionSharingOperation, setCollectionSharingOperation] = useState<
      'copy' | 'revoke' | null
    >(null),
    [membershipPending, setMembershipPending] = useState<string | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [viewed, setViewed] = useState<LibraryFile | null>(null),
    [deletionTargets, setDeletionTargets] = useState<LibraryFile[]>([]),
    [action, setAction] = useState<Action>(null),
    [shareOpen, setShareOpen] = useState(false),
    [name, setName] = useState(''),
    [collectionDescription, setCollectionDescription] = useState(''),
    [collectionName, setCollectionName] = useState(''),
    [actionError, setActionError] = useState('');
  const request = useRef(0);
  const shareTrigger = useRef<HTMLButtonElement>(null);
  const initialRequest = useRef(Boolean(initialData) && serverHydration);
  const initialRevalidation = useRef(Boolean(initialData) && !serverHydration);
  const initialContext = useRef({ favorites, collectionId });
  const initialCollections = useRef(Boolean(initialData) && serverHydration);
  const sharingFilter = useRef<HTMLButtonElement>(null);
  const clipboardFocus = useRef<{ target: HTMLElement; interaction: Interaction } | null>(null);
  const typeFilters = useRef<HTMLDivElement>(null);
  // A client navigation to another collection must never show the previous one's details.
  const activeCollection = collection?.id === collectionId ? collection : undefined;
  useLayoutEffect(() => {
    if (busy || collectionSharingOperation) return;
    const restore = clipboardFocus.current;
    clipboardFocus.current = null;
    if (
      restore?.target.isConnected &&
      !restore.target.closest('[inert]') &&
      document.activeElement === document.body
    ) {
      returnFocus(restore.target, restore.interaction);
    }
  }, [busy, collectionSharingOperation]);
  useEffect(() => {
    const strip = typeFilters.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !chosen || strip.scrollWidth <= strip.clientWidth) return;
    const start = chosen.offsetLeft;
    const end = start + chosen.offsetWidth;
    const left =
      start < strip.scrollLeft + 8
        ? Math.max(0, start - 8)
        : end > strip.scrollLeft + strip.clientWidth - 20
          ? end - strip.clientWidth + 20
          : strip.scrollLeft;
    strip.scrollTo({
      left,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [type, t]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 220);
    return () => clearTimeout(timer);
  }, [query]);
  const errorText = useCallback(
    (e: unknown) => t(e instanceof ShelfApiError && t.has(e.code) ? e.code : 'requestFailed'),
    [t],
  );
  useEffect(() => {
    if (!collectionId) return;
    if (
      initialCollections.current &&
      uploads.revision === 0 &&
      collectionId === initialContext.current.collectionId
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
  useEffect(() => {
    if (
      initialRequest.current &&
      !search &&
      type === 'all' &&
      order === 'newest' &&
      !sharedOnly &&
      uploads.revision === 0 &&
      favorites === initialContext.current.favorites &&
      collectionId === initialContext.current.collectionId
    )
      return () => {
        request.current++;
      };
    initialRequest.current = false;
    const version = ++request.current;
    if (
      !initialRevalidation.current ||
      search ||
      type !== 'all' ||
      order !== 'newest' ||
      sharedOnly
    )
      setLoading(true);
    setError('');
    setSelected([]);
    setPage(1);
    const params = new URLSearchParams({
      q: search,
      type,
      order,
      ...(favorites ? { favorite: 'true' } : {}),
      ...(sharedOnly ? { shared: 'true' } : {}),
      ...(collectionId ? { collection: collectionId } : {}),
    });
    shelfApi<LibraryPage>(`/api/v1/medias?${params}`)
      .then((r) => {
        if (version === request.current) {
          setFiles(r.files);
          setViewed((current) =>
            current ? (r.files.find((file) => file.id === current.id) ?? null) : null,
          );
          setTotal(r.total);
          setMore(r.hasMore);
        }
      })
      .catch((e) => {
        if (version === request.current) {
          setError(errorText(e));
          setFiles([]);
          setViewed(null);
          setMore(false);
        }
      })
      .finally(() => {
        if (version === request.current) {
          initialRevalidation.current = false;
          setLoading(false);
        }
      });
    return () => {
      request.current++;
    };
  }, [search, type, order, favorites, sharedOnly, collectionId, uploads.revision, errorText]);
  async function loadMore() {
    setError('');
    setLoading(true);
    const version = request.current;
    const params = new URLSearchParams({
      q: search,
      type,
      order,
      page: String(page + 1),
      ...(favorites ? { favorite: 'true' } : {}),
      ...(sharedOnly ? { shared: 'true' } : {}),
      ...(collectionId ? { collection: collectionId } : {}),
    });
    try {
      const r = await shelfApi<LibraryPage>(`/api/v1/medias?${params}`);
      if (version === request.current) {
        setFiles((prev) => [...prev, ...r.files.filter((f) => !prev.some((p) => p.id === f.id))]);
        setPage(r.page);
        setMore(r.hasMore);
      }
    } catch (e) {
      if (version === request.current) setError(errorText(e));
    } finally {
      if (version === request.current) setLoading(false);
    }
  }
  function matchesResult(candidate: LibraryFile) {
    return (
      (!favorites || candidate.favorite) &&
      (!sharedOnly || candidate.shared) &&
      candidate.name.toLowerCase().includes(search.trim().slice(0, 255).toLowerCase())
    );
  }
  function replace(file: LibraryFile) {
    const excluded = !matchesResult(file);
    if (excluded && files.some((f) => f.id === file.id)) setTotal((v) => Math.max(0, v - 1));
    setFiles((prev) => prev.map((f) => (f.id === file.id ? file : f)).filter(matchesResult));
    if (excluded) setSelected((prev) => prev.filter((id) => id !== file.id));
    setViewed((prev) => (prev?.id === file.id ? (excluded ? null : file) : prev));
  }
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
  async function copyText(value: string, origin: Element | null): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      const input = document.createElement('textarea');
      // A rendered page always has an active element.
      const focused = (
        document.activeElement === document.body ? origin : document.activeElement
      ) as HTMLElement;
      const interaction = interactionAt(focused);
      input.value = value;
      input.readOnly = true;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      (focused.closest('[role="dialog"]') || document.body).append(input);
      try {
        input.focus({ preventScroll: true });
        input.select();
        input.setSelectionRange(0, input.value.length);
        return document.execCommand('copy');
      } catch {
        return false;
      } finally {
        input.remove();
        clipboardFocus.current = { target: focused, interaction };
      }
    }
  }
  function replaceCollection(next: LibraryCollection) {
    setCollection((current) => (current?.id === next.id ? next : current));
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
  const targetFiles =
    action === 'delete'
      ? deletionTargets
      : viewed
        ? [viewed]
        : files.filter((f) => selected.includes(f.id));
  const targets =
    action === 'delete' ? deletionTargets.map((file) => file.id) : viewed ? [viewed.id] : selected;
  function openAction(next: Action) {
    if (next === 'delete') setDeletionTargets(targetFiles);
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
  async function perform(e: React.FormEvent) {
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
        const ids = [...targets];
        for (const id of ids) {
          await shelfApi(`/api/v1/medias/${id}`, { method: 'DELETE' });
          setFiles((prev) => prev.filter((f) => f.id !== id));
          setDeletionTargets((prev) => prev.filter((file) => file.id !== id));
          setSelected((prev) => prev.filter((selectedId) => selectedId !== id));
          setViewed((prev) => (prev?.id === id ? null : prev));
        }
        setViewed(null);
        setSelected([]);
        uploads.refresh();
        uploads.notify(t('removed', { count: ids.length }));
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
      await shelfApi(`/api/v1/collections/${id}/members`, {
        method: add ? 'POST' : 'DELETE',
        body: JSON.stringify({ ids: targets }),
      });
      const change = (f: LibraryFile) =>
        targets.includes(f.id)
          ? {
              ...f,
              collections: add
                ? [...new Set([...f.collections, id])]
                : f.collections.filter((c) => c !== id),
            }
          : f;
      setFiles((prev) => prev.map(change));
      setViewed((prev) => (prev ? change(prev) : prev));
      uploads.notify(t('collectionUpdated'));
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
      setMembershipPending(null);
    }
  }
  async function createMembershipCollection(e: React.FormEvent) {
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
  const closeViewer = useCallback(() => {
    setViewed(null);
  }, []);
  useEffect(() => {
    if (!viewed || action) return;
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target as HTMLElement).closest('.mobile-sheet')) return;
      if ((e.target as HTMLElement).closest('input,textarea,select,video,audio')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const i = files.findIndex((f) => f.id === viewed.id);
        // The viewer closes when its file leaves the loaded results.
        setViewed(files[(i + (e.key === 'ArrowRight' ? 1 : -1) + files.length) % files.length]);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [viewed, action, files]);
  const title = collectionId
    ? activeCollection?.name || t('collections')
    : favorites
      ? t('favorites')
      : t('library');
  const filtered = Boolean(query.trim() || search.trim() || type !== 'all');
  const emptyVariant = filtered
    ? 'search'
    : sharedOnly
      ? 'shared'
      : favorites
        ? 'favorites'
        : collectionId
          ? 'collection'
          : 'library';
  const empty = !loading && !error && !files.length;
  return (
    <>
      <section className="intro">
        {collectionId && (
          <Link className="text-button" href="/collections">
            <ArrowLeft size={14} />
            {t('collections')}
          </Link>
        )}
        <h1
          className={collectionId ? 'collection-title' : undefined}
          title={collectionId ? title : undefined}
        >
          {title}
        </h1>
        {collectionId && activeCollection?.description && (
          <p className="collection-description">{activeCollection.description}</p>
        )}
        {favorites && <p>{t('favoritesIntro')}</p>}
      </section>
      <section className="library">
        <div className="library-heading">
          <LibrarySearch value={query} onChange={setQuery} />
          <div className="sort">
            {!loading && !error && total > 0 && <span>{t('count', { count: total })}</span>}
            <LibrarySort value={order} onChange={setOrder} />
          </div>
        </div>
        <div className="library-heading">
          <div className="filters">
            <div
              className="file-type-filters"
              ref={typeFilters}
              role="group"
              aria-label={t('fileTypeFilter')}
            >
              {(['all', 'image', 'video', 'audio', 'document', 'other'] as const).map((kind) => (
                <button
                  key={kind}
                  className={type === kind ? 'chosen' : ''}
                  onClick={() => setType(kind)}
                  aria-pressed={type === kind}
                >
                  {t(`type_${kind}`)}
                </button>
              ))}
            </div>
            <button
              ref={sharingFilter}
              className={`sharing-filter${sharedOnly ? ' chosen' : ''}`}
              aria-pressed={sharedOnly}
              title={t('sharedFilterHint')}
              onClick={() => setSharedOnly((value) => !value)}
            >
              <Link2 size={15} aria-hidden="true" />
              {t('shared')}
            </button>
          </div>
          {collectionId && (
            <div className="collection-tools">
              <CollectionShareMenu
                shared={Boolean(activeCollection?.shared)}
                busy={Boolean(collectionSharingOperation)}
                triggerRef={shareTrigger}
                onCopy={() => void copyCollectionShare()}
                onSettings={() => setShareOpen(true)}
                onStop={() => void stopCollectionSharing()}
              />
              <IconButton
                aria-label={t('editCollection')}
                onClick={() => openAction('editCollection')}
              >
                <Pencil size={15} aria-hidden="true" />
              </IconButton>
              <IconButton
                aria-label={t('deleteCollection')}
                onClick={() => openAction('deleteCollection')}
              >
                <Trash2 size={15} aria-hidden="true" />
              </IconButton>
            </div>
          )}
        </div>
        <LibraryUploadCard collectionId={collectionId} />
        <MotionPresence present={selected.length > 0} className="selection-presence">
          <div className="selection-bar">
            <strong>{t('selectedCount', { count: selected.length })}</strong>
            <button className="text-button" onClick={() => setSelected(files.map((f) => f.id))}>
              {t('selectLoaded')}
            </button>
            <button
              className="button"
              onClick={() => {
                setViewed(null);
                openAction('organize');
              }}
            >
              <Layers size={15} />
              {t('organize')}
            </button>
            <button
              className="button"
              onClick={() => {
                setViewed(null);
                openAction('delete');
              }}
            >
              <Trash2 size={15} />
              {t('deleteFiles', { count: selected.length })}
            </button>
            <button
              className="icon-button"
              aria-label={t('clearSelection')}
              onClick={() => setSelected([])}
            >
              <X size={16} />
            </button>
          </div>
        </MotionPresence>
        {error && (
          <p className="shelf-error" role="alert">
            {error}{' '}
            <button className="text-button" onClick={uploads.refresh}>
              {t('retry')}
            </button>
          </p>
        )}
        <MotionGrid
          className="gallery library-gallery"
          aria-busy={loading}
          layoutKey={`${files.map((file) => file.id).join(',')}:${favorites}:${sharedOnly}:${search}:${type}`}
        >
          {files.map((file, index) => (
            <MediaCard
              key={file.id}
              file={file}
              priority={index < 12}
              shared={file.shared}
              selected={selected.includes(file.id)}
              onOpen={() => setViewed(file)}
              controls={
                <>
                  <label className="select-file">
                    <input
                      type="checkbox"
                      aria-label={t('selectFile', { name: file.name })}
                      checked={selected.includes(file.id)}
                      onChange={(event) =>
                        setSelected((previous) =>
                          event.target.checked
                            ? [...previous, file.id]
                            : previous.filter((id) => id !== file.id),
                        )
                      }
                    />
                    <Check size={12} />
                  </label>
                  <button
                    className={`favorite ${file.favorite ? 'is-favorite' : ''}`}
                    aria-label={t(file.favorite ? 'unfavorite' : 'favorite')}
                    aria-pressed={file.favorite}
                    onClick={() => void favorite(file)}
                  >
                    <LiquidHeart filled={file.favorite} size={16} />
                  </button>
                </>
              }
            />
          ))}
          {empty && (
            <LibraryEmptyState
              variant={emptyVariant}
              title={t(`emptyState.${emptyVariant}Title`)}
              description={t(`emptyState.${emptyVariant}Hint`, { action: t('organize') })}
            >
              {filtered || sharedOnly ? (
                <button
                  className="text-button"
                  onClick={() => {
                    setQuery('');
                    setSearch('');
                    setType('all');
                    setSharedOnly(false);
                  }}
                >
                  {t(filtered ? 'emptyState.reset' : 'emptyState.showAll')}
                  <ArrowRight size={16} />
                </button>
              ) : favorites ? (
                <Link href="/" className="text-button">
                  {t('backLibrary')}
                  <ArrowRight size={16} />
                </Link>
              ) : null}
            </LibraryEmptyState>
          )}
        </MotionGrid>
        {loading && <LoadingState variant={files.length ? 'inline' : 'page'} />}
        {more && !loading && (
          <div className="load-more">
            <button className="button" disabled={loading} onClick={() => void loadMore()}>
              {t('loadMore')}
            </button>
          </div>
        )}
      </section>
      {viewed && mobile && (
        <MobileLibraryViewer
          inactive={!!action}
          file={viewed}
          previousFile={
            files[
              (files.findIndex((file) => file.id === viewed.id) - 1 + files.length) % files.length
            ]
          }
          nextFile={files[(files.findIndex((file) => file.id === viewed.id) + 1) % files.length]}
          position={files.findIndex((file) => file.id === viewed.id) + 1}
          total={files.length}
          busy={busy}
          sharingOperation={sharingOperation}
          onClose={closeViewer}
          onNavigate={(direction) =>
            setViewed(
              files[
                (files.findIndex((file) => file.id === viewed.id) + direction + files.length) %
                  files.length
              ],
            )
          }
          onFavorite={() => void favorite(viewed)}
          onCopy={() => void copy(viewed)}
          onRevoke={() => void revoke(viewed)}
          onAction={openAction}
          cover={
            coverTarget
              ? { isCover: coverTarget.isCover, onToggle: () => void toggleCover() }
              : undefined
          }
        />
      )}
      {viewed && !action && !mobile && (
        <DesktopMediaViewer
          file={viewed}
          position={files.findIndex((file) => file.id === viewed.id) + 1}
          total={files.length}
          onClose={closeViewer}
          onNavigate={(direction) =>
            setViewed(
              files[
                (files.findIndex((file) => file.id === viewed.id) + direction + files.length) %
                  files.length
              ],
            )
          }
          actions={
            <>
              <button
                className="icon-button"
                aria-label={t(viewed.favorite ? 'unfavorite' : 'favorite')}
                aria-pressed={viewed.favorite}
                onClick={() => void favorite(viewed)}
              >
                <LiquidHeart key={viewed.id} filled={viewed.favorite} size={18} />
              </button>
              <a className="icon-button" aria-label={t('download')} href={viewed.links.download}>
                <ArrowDownToLine size={18} />
              </a>
              <button
                className="button primary-button"
                disabled={busy}
                aria-busy={sharingOperation === 'copy' || undefined}
                onClick={() => void copy(viewed)}
              >
                {sharingOperation === 'copy' ? <LoadingMark size={18} /> : <Copy size={15} />}
                {t('share')}
              </button>
            </>
          }
          secondaryActions={
            <>
              <button className="text-button" onClick={() => openAction('rename')}>
                <Pencil size={14} />
                {tc('rename')}
              </button>
              <button className="text-button" onClick={() => openAction('organize')}>
                <Layers size={14} />
                {t('organize')}
              </button>
              {coverTarget && (
                <TextButton
                  disabled={busy}
                  aria-busy={savingCover || undefined}
                  onClick={() => void toggleCover()}
                >
                  {coverTarget.isCover ? <ImageMinus size={14} /> : <ImagePlus size={14} />}
                  {t(coverTarget.isCover ? 'removeCover' : 'setAsCover')}
                </TextButton>
              )}
              {viewed.shared && (
                <>
                  <a
                    className="text-button"
                    target="_blank"
                    rel="noreferrer"
                    href={viewed.links.share}
                  >
                    {t('preview')}
                    <ArrowUpRight size={14} />
                  </a>
                  <button
                    className="text-button sharing-revoke"
                    disabled={busy}
                    aria-busy={sharingOperation === 'revoke' || undefined}
                    onClick={() => void revoke(viewed)}
                  >
                    {sharingOperation === 'revoke' ? (
                      <LoadingMark size={18} />
                    ) : (
                      <Link2Off size={14} />
                    )}
                    {t('stopSharing')}
                  </button>
                </>
              )}
              <button className="text-button" onClick={() => openAction('delete')}>
                <Trash2 size={14} />
                {tc('delete')}
              </button>
            </>
          }
        />
      )}
      {action && (
        <Dialog
          mobilePresentation="sheet"
          canClose={!busy}
          title={t(
            action === 'delete'
              ? 'confirmDelete'
              : action === 'organize'
                ? 'organize'
                : action === 'editCollection'
                  ? 'editCollection'
                  : action === 'deleteCollection'
                    ? 'confirmDeleteCollection'
                    : 'rename',
            { count: targets.length },
          )}
          onClose={closeAction}
        >
          {action === 'organize' ? (
            <div className="shelf-form">
              <AffectedFiles files={targetFiles} />
              <p>{t('membershipHint')}</p>
              <CollectionMembershipList
                files={targetFiles}
                busy={busy}
                pending={membershipPending}
                revision={membershipRevision}
                onMembership={membership}
                emptyState={
                  <form className="membership-create" onSubmit={createMembershipCollection}>
                    <p>{t('createCollectionFirst')}</p>
                    <Input
                      autoFocus
                      label={t('collectionName')}
                      autoComplete="off"
                      required
                      isDisabled={busy}
                      maxLength={COLLECTION_NAME_MAX_LENGTH}
                      description={t('collectionNameLength', {
                        count: collectionName.length,
                        max: COLLECTION_NAME_MAX_LENGTH,
                      })}
                      value={collectionName}
                      onValueChange={setCollectionName}
                    />
                    <div className="dialog-actions">
                      <Button isDisabled={busy} onPress={closeAction}>
                        {tc('cancel')}
                      </Button>
                      <button
                        className="button primary-button"
                        disabled={
                          busy ||
                          !collectionName.trim() ||
                          collectionName.length > COLLECTION_NAME_MAX_LENGTH
                        }
                        aria-busy={busy || undefined}
                      >
                        {busy && <LoadingMark size={18} />}
                        {t('createAndAdd')}
                      </button>
                    </div>
                  </form>
                }
              />
              {actionError && <FormError message={actionError} />}
            </div>
          ) : (
            <form className="shelf-form dialog-layout-body" onSubmit={perform}>
              <div className="dialog-scroll-body">
                {actionError && <FormError message={actionError} />}
                {action === 'delete' ? (
                  <>
                    <AffectedFiles files={targetFiles} />
                    <p>{t('deleteWarning')}</p>
                  </>
                ) : action === 'deleteCollection' ? (
                  <p>
                    <strong>{activeCollection?.name || t('collections')}</strong>
                    <br />
                    {t('deleteCollectionHint')}
                  </p>
                ) : (
                  <>
                    <Input
                      label={t(action === 'editCollection' ? 'collectionTitle' : 'fileName')}
                      required
                      maxLength={action === 'editCollection' ? COLLECTION_NAME_MAX_LENGTH : 255}
                      description={
                        action === 'editCollection'
                          ? t('collectionNameLength', {
                              count: name.length,
                              max: COLLECTION_NAME_MAX_LENGTH,
                            })
                          : undefined
                      }
                      value={name}
                      onValueChange={setName}
                    />
                    {action === 'editCollection' && (
                      <Textarea
                        label={t('collectionDescription')}
                        description={t('collectionDescriptionHint', {
                          count: collectionDescription.length,
                          max: COLLECTION_DESCRIPTION_MAX_LENGTH,
                        })}
                        rows={8}
                        maxLength={COLLECTION_DESCRIPTION_MAX_LENGTH}
                        value={collectionDescription}
                        onValueChange={setCollectionDescription}
                      />
                    )}
                  </>
                )}
              </div>
              <div className="dialog-actions">
                <Button isDisabled={busy} onPress={closeAction}>
                  {tc('cancel')}
                </Button>
                <button
                  disabled={
                    busy ||
                    (action === 'editCollection' &&
                      (!name.trim() ||
                        name.length > COLLECTION_NAME_MAX_LENGTH ||
                        collectionDescription.trim().length > COLLECTION_DESCRIPTION_MAX_LENGTH))
                  }
                  aria-busy={busy || undefined}
                  className="button primary-button"
                >
                  {busy && <LoadingMark size={18} />}
                  {tc(
                    action === 'delete' || action === 'deleteCollection'
                      ? 'delete'
                      : action === 'editCollection'
                        ? 'save'
                        : 'rename',
                  )}
                </button>
              </div>
            </form>
          )}
        </Dialog>
      )}
      {shareOpen && activeCollection && (
        <CollectionShareDialog
          collection={activeCollection}
          returnFocusRef={shareTrigger}
          onChange={replaceCollection}
          onClose={() => setShareOpen(false)}
        />
      )}
    </>
  );
}

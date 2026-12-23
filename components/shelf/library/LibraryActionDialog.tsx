import { useTranslations } from 'next-intl';
import { FormError } from '@/components/ui/FormError';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { Button, Input } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { Textarea } from '@/components/ui/Textarea';
import {
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
  DELETED_FILE_DAYS,
} from '@/lib/config/library';
import { CollectionMembershipList } from '../CollectionMembershipList';
import { Dialog } from '../Dialog';
import { AffectedFiles } from './AffectedFiles';
import type { useLibraryDialog } from './useLibraryDialog';

export function LibraryActionDialog({
  dialog,
  busy,
  collectionTitle,
}: {
  dialog: ReturnType<typeof useLibraryDialog>;
  busy: boolean;
  collectionTitle?: string;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const {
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
    closeAction,
    perform,
    membership,
    createMembershipCollection,
  } = dialog;
  return (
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
                  <ActionButton
                    primary
                    type="submit"
                    disabled={
                      busy ||
                      !collectionName.trim() ||
                      collectionName.length > COLLECTION_NAME_MAX_LENGTH
                    }
                    aria-busy={busy || undefined}
                  >
                    {busy && <LoadingMark size={18} />}
                    {tc('create')}
                  </ActionButton>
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
                <p>{t('deleteWarning', { count: targets.length, days: DELETED_FILE_DAYS })}</p>
              </>
            ) : action === 'deleteCollection' ? (
              <p>
                <strong>{collectionTitle || t('collections')}</strong>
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
            <ActionButton
              primary
              type="submit"
              disabled={
                busy ||
                (action === 'editCollection' &&
                  (!name.trim() ||
                    name.length > COLLECTION_NAME_MAX_LENGTH ||
                    collectionDescription.trim().length > COLLECTION_DESCRIPTION_MAX_LENGTH))
              }
              aria-busy={busy || undefined}
            >
              {busy && <LoadingMark size={18} />}
              {tc(
                action === 'delete' || action === 'deleteCollection'
                  ? 'delete'
                  : action === 'editCollection'
                    ? 'save'
                    : 'rename',
              )}
            </ActionButton>
          </div>
        </form>
      )}
    </Dialog>
  );
}

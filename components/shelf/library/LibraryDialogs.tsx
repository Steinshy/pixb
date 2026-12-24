import { CollectionShareDialog } from '../CollectionShareDialog';
import { FileShareDialog } from '../FileShareDialog';
import { ChangeDateDialog } from './ChangeDateDialog';
import { LibraryActionDialog } from './LibraryActionDialog';
import { ResetOrderDialog } from './ResetOrderDialog';
import type { useLibrary } from './useLibrary';

/** The one dialog open over the library, if any. */
export function LibraryDialogs({ library }: { library: ReturnType<typeof useLibrary> }) {
  const { uploads, feed, sharing, fileActions, arrange, dialog, shareTrigger } = library;
  const { viewed, setViewed } = feed;
  const { activeCollection } = sharing;
  const { action, targetFiles, closeAction } = dialog;
  return (
    <>
      {action === 'share' && viewed && (
        <FileShareDialog file={viewed} onChange={feed.replace} onClose={closeAction} />
      )}
      {action === 'date' && targetFiles.length > 0 && (
        <ChangeDateDialog
          files={targetFiles}
          uploads={uploads}
          onSaved={() => {
            setViewed(null);
            closeAction();
          }}
          onClose={closeAction}
        />
      )}
      {action && action !== 'share' && action !== 'date' && (
        <LibraryActionDialog
          dialog={dialog}
          busy={fileActions.busy}
          collectionTitle={activeCollection?.name}
        />
      )}
      {arrange.confirming && (
        <ResetOrderDialog
          busy={arrange.saving}
          onClose={() => arrange.setConfirming(false)}
          onConfirm={arrange.reset}
        />
      )}
      {sharing.shareOpen && activeCollection && (
        <CollectionShareDialog
          collection={activeCollection}
          returnFocusRef={shareTrigger}
          onChange={sharing.replaceCollection}
          onClose={() => sharing.setShareOpen(false)}
        />
      )}
    </>
  );
}

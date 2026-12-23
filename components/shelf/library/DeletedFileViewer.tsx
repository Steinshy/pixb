import type { Dispatch, SetStateAction } from 'react';
import { useMobileLayout } from '@/lib/hooks/useMobileLayout';
import type { LibraryFile } from '@/types/library';
import { MobileLibraryViewer } from '../MobileLibraryViewer';
import { DesktopMediaViewer } from '../ViewerMedia';
import { useViewerKeys } from './useViewerKeys';

/** A look at a deleted file before restoring it. It has no actions of its own. */
export function DeletedFileViewer({
  viewed,
  files,
  setViewed,
}: {
  viewed: LibraryFile;
  files: LibraryFile[];
  setViewed: Dispatch<SetStateAction<LibraryFile | null>>;
}) {
  const mobile = useMobileLayout();
  const index = files.findIndex((file) => file.id === viewed.id);
  const at = (direction: number) => files[(index + direction + files.length) % files.length];
  const navigate = (direction: number) => setViewed(at(direction));
  useViewerKeys(true, navigate);
  const shared = {
    file: { ...viewed, links: { ...viewed.links, download: null } },
    position: index + 1,
    total: files.length,
    onClose: () => setViewed(null),
    onNavigate: navigate,
  };
  return mobile ? (
    <MobileLibraryViewer {...shared} previousFile={at(-1)} nextFile={at(1)} busy={false} />
  ) : (
    <DesktopMediaViewer {...shared} />
  );
}

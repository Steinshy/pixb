import { useTranslations } from 'next-intl';
import { LoadingState } from '@/components/ui/LoadingState';
import { ActionButton } from '@/components/ui/ShelfButtons';

export function LibraryLoadMore({
  loading,
  hasFiles,
  more,
  onLoadMore,
}: {
  loading: boolean;
  hasFiles: boolean;
  more: boolean;
  onLoadMore: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <>
      {loading && <LoadingState variant={hasFiles ? 'inline' : 'page'} />}
      {more && !loading && (
        <div className="load-more">
          <ActionButton disabled={loading} onClick={onLoadMore}>
            {t('loadMore')}
          </ActionButton>
        </div>
      )}
    </>
  );
}

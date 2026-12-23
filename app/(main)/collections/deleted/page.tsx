import { RecentlyDeleted } from '@/components/shelf/RecentlyDeleted';
import { getPageMetadata } from '@/lib/server/pageMetadata';

export const generateMetadata = () => getPageMetadata('recentlyDeletedTitle');
export default function RecentlyDeletedPage() {
  return <RecentlyDeleted />;
}

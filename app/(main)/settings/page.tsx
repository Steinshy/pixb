import { getPageMetadata } from '@/lib/server/pageMetadata';
export const generateMetadata = () => getPageMetadata('settingsTitle');
import { ShelfSettings } from '@/components/shelf/ShelfSettings';
import { getPageAuth } from '@/lib/server/pageAuth';
import { isDemoLocked } from '@/lib/server/demo';
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const auth = await getPageAuth();
  const { tab } = await searchParams;
  return (
    <ShelfSettings
      initialTab={Array.isArray(tab) ? tab[0] : tab}
      // Demo visitors can look around; the server refuses their changes too.
      readOnly={Boolean(auth?.user && isDemoLocked(auth.user))}
    />
  );
}

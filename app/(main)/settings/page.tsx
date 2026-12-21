import { getPageMetadata } from '@/lib/server/pageMetadata';
export const generateMetadata = () => getPageMetadata('settingsTitle');
import { redirect } from 'next/navigation';
import { ShelfSettings } from '@/components/shelf/ShelfSettings';
import { getPageAuth } from '@/lib/server/pageAuth';
import { isDemoLocked } from '@/lib/server/demo';
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  // A shared demo account has no settings it can change.
  const auth = await getPageAuth();
  if (auth?.user && isDemoLocked(auth.user)) redirect('/');
  const { tab } = await searchParams;
  return <ShelfSettings initialTab={Array.isArray(tab) ? tab[0] : tab} />;
}

import { getPageMetadata } from '@/lib/server/pageMetadata';
export const generateMetadata = () => getPageMetadata('settingsTitle');
import { ShelfSettings } from '@/components/shelf/ShelfSettings';
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { tab } = await searchParams;
  return <ShelfSettings initialTab={Array.isArray(tab) ? tab[0] : tab} />;
}

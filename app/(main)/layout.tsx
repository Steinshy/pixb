import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { getPageAuth } from '@/lib/server/pageAuth';
import { demoAccount, demoEntry, demoBrowseOnly, isDemoLocked } from '@/lib/server/demo';
import { getInitialCollections, getInitialLibraryData } from '@/lib/server/libraryInitialData';
import { APP_VERSION } from '@/lib/server/version';
import { serializeUser } from '@/lib/server/serializers/user';
import UserProvider from '@/components/providers/UserProvider';
import { ThemeProvider } from '@/lib/contexts/ThemeContext';
import { OfflineSupport } from '@/components/shelf/OfflineSupport';
import { ShelfUploads } from '@/components/shelf/ShelfUploads';
import { ShelfShell } from '@/components/shelf/ShelfShell';
export const dynamic = 'force-dynamic';
export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const auth = await getPageAuth();
  const pathname = (await headers()).get('x-current-path') || '';
  // A demo has no sign-in page: visitors go straight into the shared account.
  if (!auth?.user || !auth.session) redirect(demoAccount() ? demoEntry(pathname || '/') : '/login');
  const demo = isDemoLocked(auth.user);
  // Finish the cached initial results before streaming the shell's footer.
  // The page reuses this request-local result instead of querying twice.
  if (pathname === '/') await getInitialLibraryData();
  else if (pathname === '/favorites') await getInitialLibraryData({ favorites: true });
  else if (pathname === '/collections') await getInitialCollections();
  else {
    const collectionId = /^\/collections\/(\d+)$/.exec(pathname)?.[1];
    if (collectionId) await getInitialLibraryData({ collectionId });
  }
  return (
    <UserProvider initialUser={serializeUser(auth.user, '')}>
      <ThemeProvider initialTheme={auth.user.theme} persist>
        <OfflineSupport />
        <ShelfUploads readOnly={demoBrowseOnly(auth.user)}>
          <ShelfShell
            username={auth.user.username}
            demo={demo}
            // Anyone can walk into a demo, so it keeps its version to itself.
            version={demo ? undefined : APP_VERSION}
          >
            {children}
          </ShelfShell>
        </ShelfUploads>
      </ThemeProvider>
    </UserProvider>
  );
}

import { notFound, redirect } from 'next/navigation';
import { AppSignIn } from '@/components/shelf/AppSignIn';
import { AuthForm } from '@/components/shelf/AuthForm';
import { isAppChallenge, isAppState } from '@/lib/server/appSignIn';
import { getAuthFromRequest } from '@/lib/server/auth';
import { isEmailConfigured } from '@/lib/server/email';
import { getSetupStatus } from '@/lib/server/instance';
import { getPageMetadata } from '@/lib/server/pageMetadata';

export const generateMetadata = () => getPageMetadata('loginTitle');
export const dynamic = 'force-dynamic';

/** Opened by the phone app in a browser, where passkeys work for this server's address. */
export default async function AppSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ challenge?: unknown; state?: unknown }>;
}) {
  if ((await getSetupStatus()).required) redirect('/setup');
  const { challenge, state } = await searchParams;
  if (!isAppChallenge(challenge) || !isAppState(state)) notFound();

  const auth = await getAuthFromRequest();
  if (auth?.user && auth.session)
    return <AppSignIn username={auth.user.username} challenge={challenge} state={state} />;
  return (
    <AuthForm
      emailConfigured={await isEmailConfigured()}
      destination={`/login/app?${new URLSearchParams({ challenge, state })}`}
    />
  );
}

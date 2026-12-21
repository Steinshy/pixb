import { setPixbSessionCookie } from '@/lib/server/cookies';
import { demoAccount, demoDestination, findDemoUser } from '@/lib/server/demo';
import { withAppRouteLogger } from '@/lib/server/logger';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/server/rateLimit';
import { startSession } from '@/lib/server/sessions';
import { notFound } from '@/lib/server/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const go = (location: string) =>
  new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });

// Opening a demo signs the visitor in to the shared account and takes them where they were going.
// The account makes itself on the first visit after setup, with a password nobody knows, and
// has no second factor: demo mode keeps both from being set.
export const GET = withAppRouteLogger(async (request: Request) => {
  if (!demoAccount()) return notFound();
  if (!checkRateLimit(`demo:${getClientIp(request)}`, { maxAttempts: 30, windowMs: 15 * 60_000 })) {
    return rateLimitResponse();
  }
  const user = await findDemoUser();
  // Before setup there is no account yet, and nothing to open.
  if (!user) return notFound();
  const { token, expiresAt } = await startSession(user.id);
  await setPixbSessionCookie(token, expiresAt, request);
  return go(demoDestination(new URL(request.url).searchParams.get('next')));
});

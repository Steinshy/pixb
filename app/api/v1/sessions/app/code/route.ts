import { isAppChallenge, issueAppSignInCode } from '@/lib/server/appSignIn';
import { jsonError, jsonOk, parseJsonBody, requireApiAuth } from '@/lib/server/api';
import { withAppRouteLogger } from '@/lib/server/logger';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  if (isDemoLocked(auth.user)) return demoLockedResponse();

  const body = await parseJsonBody<{ challenge?: unknown }>(request);
  if (!isAppChallenge(body?.challenge)) return jsonError('Invalid input', 422);

  const grant = { sessionId: auth.session.id, userId: auth.user.id };
  return jsonOk({ code: issueAppSignInCode(grant, body.challenge) });
});

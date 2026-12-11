import { prisma } from '@/lib/db/prisma';
import { redeemAppSignInCode } from '@/lib/server/appSignIn';
import { jsonError, jsonOk, parseJsonBody } from '@/lib/server/api';
import { withAppRouteLogger } from '@/lib/server/logger';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/server/rateLimit';
import { startSession } from '@/lib/server/sessions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  const limit = { maxAttempts: 10, windowMs: 15 * 60 * 1000 };
  if (!checkRateLimit(`app-sign-in:${getClientIp(request)}`, limit)) return rateLimitResponse();

  const body = await parseJsonBody<{ code?: unknown; verifier?: unknown }>(request);
  const grant =
    typeof body?.code === 'string' && typeof body.verifier === 'string'
      ? redeemAppSignInCode(body.code, body.verifier)
      : null;
  // The browser session that approved this must still be signed in.
  const approved =
    grant &&
    (await prisma.session.findFirst({
      where: { id: grant.sessionId, user_id: grant.userId, expires_at: { gt: new Date() } },
      select: { user_id: true },
    }));
  if (!approved) return jsonError('Unauthorized', 401);

  const { token, expiresAt } = await startSession(approved.user_id);
  return jsonOk({ token, expires_at: expiresAt.toISOString() });
});

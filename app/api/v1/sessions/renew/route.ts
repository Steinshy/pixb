import { renewSession } from '@/lib/server/auth';
import { jsonError, jsonOk, parseJsonBody } from '@/lib/server/api';
import { withAppRouteLogger } from '@/lib/server/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The token comes from the body, never the cookie: browser scripts can't read the cookie, and
// renewing from it would hand them a long-lived token.
export const POST = withAppRouteLogger(async (request: Request) => {
  const body = await parseJsonBody<{ token?: unknown }>(request);
  const renewed = typeof body?.token === 'string' ? await renewSession(body.token) : null;
  if (!renewed) return jsonError('Unauthorized', 401);

  return jsonOk({ token: renewed.token, expires_at: renewed.expiresAt.toISOString() });
});

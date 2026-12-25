import { jsonError, parseJsonBody, requireApiAuth, validationError } from '@/lib/server/api';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';
import { connectImmich, ImmichError, type Immich } from '@/lib/server/imports/immich';
import { getInstanceSettings } from '@/lib/server/instance';
import { checkRateLimit, rateLimitResponse } from '@/lib/server/rateLimit';

type Access = { userId: bigint; address: string; key: string; immich: Immich };

/**
 * Tries someone's key on the Immich server of the instance. Only a signed-in person can, not an API
 * key, and only so often, so PixB is no way to guess keys. An address in the request is refused:
 * the only one ever called is the administrator's.
 */
export async function openImmich(request: Request, purpose: string): Promise<Access | Response> {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  if (isDemoLocked(auth.user)) return demoLockedResponse();
  const body = await parseJsonBody<Record<string, unknown>>(request);
  if (body?.source !== 'immich') return validationError({ source: ['is invalid'] });
  if ('address' in body) return validationError({ address: ['is not allowed'] });
  if (typeof body.key !== 'string' || !body.key.trim())
    return validationError({ key: ['is required'] });
  const { immichUrl: address } = await getInstanceSettings();
  if (!address) return jsonError('No Immich server is set', 404);
  const userId = auth.user.id;
  if (!checkRateLimit(`import:${purpose}:${userId}`, { maxAttempts: 10, windowMs: 15 * 60 * 1000 }))
    return rateLimitResponse();
  const key = body.key.trim();
  try {
    return { userId, address, key, immich: await connectImmich(address, key, request.signal) };
  } catch (error) {
    if (error instanceof ImmichError) return refusal(error);
    throw error;
  }
}

/** Always 422: a 401 would read as "sign in to PixB again", and proxies replace a 502. */
export function refusal({ code, permission }: ImmichError): Response {
  return Response.json(
    {
      message: 'Immich could not be used',
      // Anything unexpected about its answers means it can't be used right now.
      code: code === 'notFound' || code === 'tooLarge' ? 'unreachable' : code,
      ...(permission && { items: { permission: [permission] } }),
    },
    { status: 422 },
  );
}

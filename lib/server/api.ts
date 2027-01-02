import { NextResponse } from 'next/server';

import { getAuthFromRequest, type AuthResult } from '@/lib/server/auth';
import { errorCodeForStatus } from '@/lib/server/errorCodes';
import { isAdmin } from '@/lib/server/roles';

type ApiErrorItems = Record<string, string | string[] | undefined>;

type ApiAuthResult = AuthResult & {
  user: NonNullable<AuthResult['user']>;
  session: NonNullable<AuthResult['session']>;
};

export async function requireApiAuth(request?: Request): Promise<ApiAuthResult | Response> {
  const auth = await getAuthFromRequest(request);
  if (!auth?.user || !auth?.session) {
    return unauthorized();
  }

  return auth as ApiAuthResult;
}

export async function requireApiAdmin(request?: Request): Promise<ApiAuthResult | Response> {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  if (!isAdmin(auth.user.role)) return forbidden();
  return auth;
}

// Far above the largest batch a route takes, so only a body no one should send is refused.
const JSON_BODY_LIMIT = 1024 * 1024;

/**
 * The JSON of a request, or null when it isn't JSON or is larger than `maxBytes`. Bodies are read
 * before some routes know who is asking, so they are never read without a limit.
 */
export async function parseJsonBody<T = Awaited<ReturnType<Request['json']>>>(
  request: Request,
  maxBytes = JSON_BODY_LIMIT,
): Promise<T | null> {
  try {
    if (Number(request.headers.get('content-length')) > maxBytes) {
      await request.body?.cancel();
      return null;
    }
    if (!request.body) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    // The length header can be missing or wrong. Leaving the loop early cancels the stream.
    for await (const chunk of request.body) {
      size += chunk.byteLength;
      if (size > maxBytes) return null;
      chunks.push(chunk);
    }
    return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as T;
  } catch {
    return null;
  }
}

export function jsonOk<T>(body: T, status = 200): Response {
  return NextResponse.json(body, { status });
}

export function jsonNoContent(status = 200): Response {
  return NextResponse.json({}, { status });
}

export function jsonError(message: string, status: number, items?: ApiErrorItems): Response {
  const code = errorCodeForStatus(status);
  return NextResponse.json(items ? { message, code, items } : { message, code }, { status });
}

function unauthorized(): Response {
  return jsonError('Unauthorized', 401);
}

function forbidden(): Response {
  return jsonError('Forbidden', 403);
}

export function validationError(items: ApiErrorItems): Response {
  return jsonError('Validation failed', 422, items);
}

export function notFound(message = 'Not found'): Response {
  return jsonError(message, 404);
}

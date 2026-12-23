import { NextResponse } from 'next/server';
import { requestOrigin } from '@/lib/server/publicUrl';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/server/rateLimit';
import type { UnlockResult } from '@/lib/server/shareUnlock';

/** Answers a visitor's password and remembers a correct one in a cookie. */
export async function unlockResponse(
  request: Request,
  {
    limit,
    cookie,
    path,
    unlock,
  }: {
    limit: string;
    cookie: string;
    path: string;
    unlock: (password: unknown) => Promise<UnlockResult>;
  },
): Promise<Response> {
  if (!checkRateLimit(`${limit}:${getClientIp(request)}`, { maxAttempts: 5 }))
    return rateLimitResponse();
  const body = await request.json().catch(() => null);
  const result = await unlock(body?.password);
  if (result.state === 'expired')
    return NextResponse.json({ state: result.state }, { status: 410 });
  if (result.state !== 'unlocked') return NextResponse.json({ state: 'invalid' }, { status: 401 });
  const response = NextResponse.json(
    { state: 'available' },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
  response.cookies.set({
    name: cookie,
    value: result.token,
    httpOnly: true,
    sameSite: 'lax',
    secure: new URL(requestOrigin(request.headers, request.url)).protocol === 'https:',
    path,
    expires: result.expiresAt,
  });
  return response;
}

import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/server/api';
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
  // Per address first, so one that is already stopped uses none of the link's allowance. The
  // link's own limit holds however many addresses the attempts come from.
  if (
    !checkRateLimit(`${limit}:${getClientIp(request)}`, { maxAttempts: 5 }) ||
    !checkRateLimit(`link:${limit}`, { maxAttempts: 100 })
  )
    return rateLimitResponse();
  const body = await parseJsonBody(request);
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

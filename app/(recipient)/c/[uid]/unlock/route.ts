import { NextResponse } from 'next/server';
import { collectionUnlockCookieName, unlockCollection } from '@/lib/server/collectionShares';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/server/rateLimit';
import { requestOrigin } from '@/lib/server/publicUrl';

export async function POST(
  request: Request,
  context: { params: Promise<{ uid: string }> },
): Promise<Response> {
  const { uid } = await context.params;
  const key = `collection-unlock:${uid}:${getClientIp(request)}`;
  if (!checkRateLimit(key, { maxAttempts: 5 })) return rateLimitResponse();
  const body = await request.json().catch(() => null);
  const result = await unlockCollection(uid, body?.password);
  if (result.state === 'expired')
    return NextResponse.json({ state: result.state }, { status: 410 });
  if (result.state !== 'unlocked') return NextResponse.json({ state: 'invalid' }, { status: 401 });
  const response = NextResponse.json(
    { state: 'available' },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
  response.cookies.set({
    name: collectionUnlockCookieName(uid),
    value: result.token,
    httpOnly: true,
    sameSite: 'lax',
    secure: new URL(requestOrigin(request.headers, request.url)).protocol === 'https:',
    path: `/c/${encodeURIComponent(uid)}`,
    expires: result.expiresAt,
  });
  return response;
}

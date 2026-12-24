import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { withAppRouteLogger } from '@/lib/server/logger';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/server/rateLimit';
import { getRpId, generatePasskeyAuthenticationOptions } from '@/lib/server/webauthn';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  // Every call stores a challenge and needs no account. The sign-in page asks for one at each visit,
  // so this leaves plenty of room for a household behind one address.
  if (!checkRateLimit(`passkey-options:${getClientIp(request)}`, { maxAttempts: 60 })) {
    return rateLimitResponse();
  }

  const options = await generatePasskeyAuthenticationOptions({ rpId: getRpId(request) });

  await prisma.authChallenge.create({
    data: {
      challenge: options.challenge,
      type: 'webauthn_authenticate',
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
    },
  });

  return NextResponse.json(options);
});

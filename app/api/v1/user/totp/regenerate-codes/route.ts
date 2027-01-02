import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db/prisma';
import { parseJsonBody } from '@/lib/server/api';
import { getAuthFromRequest } from '@/lib/server/auth';
import { withAppRouteLogger } from '@/lib/server/logger';
import { checkRateLimit, rateLimitResponse, getClientIp } from '@/lib/server/rateLimit';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyTotpToken,
  decryptTotpSecret,
} from '@/lib/server/totp';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  const auth = await getAuthFromRequest();
  if (!auth?.user) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  if (isDemoLocked(auth.user)) return demoLockedResponse();

  const ip = getClientIp(request);
  if (!checkRateLimit(`regenerate-codes:${ip}`, { maxAttempts: 3, windowMs: 15 * 60 * 1000 })) {
    return rateLimitResponse();
  }

  const user = auth.user;

  const totpRecord = await prisma.totpSecret.findUnique({ where: { user_id: user.id } });
  if (!totpRecord || !totpRecord.enabled) {
    return NextResponse.json({ message: '2FA is not enabled.' }, { status: 400 });
  }

  const body = await parseJsonBody(request);
  const totpCode = body?.totp_code?.toString() || '';
  // Never the password: recovery codes get past the second step, so only that step may renew them.
  if (!verifyTotpToken(decryptTotpSecret(totpRecord.secret), totpCode)) {
    return NextResponse.json({ message: 'Invalid code.' }, { status: 400 });
  }

  // Generate new recovery codes
  const codes = generateRecoveryCodes();
  const hashedCodes = await Promise.all(codes.map((c) => hashRecoveryCode(c)));

  await prisma.$transaction([
    prisma.recoveryCode.deleteMany({ where: { user_id: user.id } }),
    ...hashedCodes.map((hash) =>
      prisma.recoveryCode.create({
        data: { code: hash, user_id: user.id },
      }),
    ),
  ]);

  return NextResponse.json({ recovery_codes: codes });
});

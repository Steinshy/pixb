import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { parseJsonBody } from '@/lib/server/api';
import { setPixbSessionCookie } from '@/lib/server/cookies';
import { startSession } from '@/lib/server/sessions';
import { withAppRouteLogger } from '@/lib/server/logger';
import {
  TOTP_CODE_LIFETIME_MS,
  decryptTotpSecret,
  verifyTotpToken,
  verifyRecoveryCode,
} from '@/lib/server/totp';
import {
  checkRateLimit,
  rateLimitResponse,
  getClientIp as getRateLimitIp,
} from '@/lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const challengeGone = () =>
  NextResponse.json({ message: 'Challenge expired or invalid.' }, { status: 400 });
const wrongRecoveryCode = () =>
  NextResponse.json({ message: 'Invalid recovery code.' }, { status: 400 });

export const POST = withAppRouteLogger(async (request: Request) => {
  const ip = getRateLimitIp(request);
  if (!checkRateLimit(`totp-verify:${ip}`, { maxAttempts: 5, windowMs: 15 * 60 * 1000 })) {
    return rateLimitResponse();
  }

  const body = await parseJsonBody(request);
  const challenge = body?.challenge?.toString() || '';
  const code = body?.code?.toString() || '';
  const isRecovery = body?.is_recovery === true;

  if (!challenge || !code) {
    return NextResponse.json({ message: 'Invalid request.' }, { status: 400 });
  }

  // Look up the challenge
  const authChallenge = await prisma.authChallenge.findUnique({ where: { challenge } });
  if (
    !authChallenge ||
    authChallenge.type !== 'totp' ||
    !authChallenge.user_id ||
    authChallenge.expires_at < new Date()
  ) {
    return challengeGone();
  }

  const userId = authChallenge.user_id;

  // Per account too, whatever the address. Only someone who knows the password gets this far.
  if (
    !checkRateLimit(`totp-verify:account:${userId}`, { maxAttempts: 10, windowMs: 15 * 60 * 1000 })
  ) {
    return rateLimitResponse();
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    return NextResponse.json({ message: 'Invalid credentials.' }, { status: 401 });
  }

  let recoveryCodeId: bigint | undefined;
  if (isRecovery) {
    // Try recovery codes
    // eslint-disable-next-line pixb/bounded-find-many -- one account's unused recovery codes, a fixed set per user.
    const recoveryCodes = await prisma.recoveryCode.findMany({
      where: { user_id: userId, used: false },
    });

    for (const rc of recoveryCodes) {
      if (await verifyRecoveryCode(code, rc.code)) {
        recoveryCodeId = rc.id;
        break;
      }
    }

    if (recoveryCodeId === undefined) return wrongRecoveryCode();
  } else {
    // Verify TOTP
    const totpRecord = await prisma.totpSecret.findUnique({ where: { user_id: userId } });
    if (!totpRecord?.enabled) {
      return NextResponse.json({ message: '2FA is not enabled.' }, { status: 400 });
    }

    const secret = decryptTotpSecret(totpRecord.secret);
    // A code opens one session. masontail: kept in memory, so a restart forgets which codes were
    // used; a "last used code" column would remember.
    if (
      !verifyTotpToken(secret, code) ||
      !checkRateLimit(`totp-used:${userId}:${code}`, {
        maxAttempts: 1,
        windowMs: TOTP_CODE_LIFETIME_MS,
      })
    ) {
      return NextResponse.json({ message: 'Invalid code.' }, { status: 400 });
    }
  }

  // Claim the challenge, then the recovery code: of two requests at once only one gets each, and
  // one that loses the challenge spends no recovery code.
  const claimed = await prisma.authChallenge.deleteMany({ where: { id: authChallenge.id } });
  if (claimed.count !== 1) return challengeGone();
  if (recoveryCodeId !== undefined) {
    const spent = await prisma.recoveryCode.updateMany({
      where: { id: recoveryCodeId, used: false },
      data: { used: true, used_at: new Date() },
    });
    if (spent.count !== 1) return wrongRecoveryCode();
  }

  // Create session
  const { token, expiresAt } = await startSession(userId);
  await setPixbSessionCookie(token, expiresAt, request);

  return NextResponse.json({
    token,
    expires_at: expiresAt.toISOString(),
  });
});

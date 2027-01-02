import crypto from 'crypto';
import { NextResponse } from 'next/server';

import { validationError, parseJsonBody } from '@/lib/server/api';
import { hashPassword } from '@/lib/server/passwords';
import { prisma } from '@/lib/db/prisma';
import { withAppRouteLogger } from '@/lib/server/logger';
import { checkRateLimit, rateLimitResponse, getClientIp } from '@/lib/server/rateLimit';
import { retireOldAccess } from '@/lib/server/users/account';
import { PASSWORD_REGEX } from '@/lib/utils/validationPatterns';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  const ip = getClientIp(request);
  if (
    !checkRateLimit(`password-reset-confirm:${ip}`, { maxAttempts: 5, windowMs: 15 * 60 * 1000 })
  ) {
    return rateLimitResponse();
  }

  const body = await parseJsonBody(request);
  const token = body?.token?.toString() || '';
  const password = body?.password?.toString() || '';

  if (!token) {
    return NextResponse.json({ message: 'Invalid or expired token.' }, { status: 400 });
  }

  if (!PASSWORD_REGEX.test(password)) return validationError({ password: ['is invalid'] });

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  const resetRecord = await prisma.passwordReset.findUnique({
    where: { token_hash: tokenHash },
  });

  if (!resetRecord || resetRecord.used || resetRecord.expires_at < new Date()) {
    return NextResponse.json({ message: 'Invalid or expired token.' }, { status: 400 });
  }

  const passwordDigest = await hashPassword(password);

  const reset = await prisma.$transaction(async (tx) => {
    // Claimed first: of two requests with the same link, only one sets the password.
    const claimed = await tx.passwordReset.updateMany({
      where: { id: resetRecord.id, used: false },
      data: { used: true, used_at: new Date() },
    });
    if (claimed.count !== 1) return false;
    await tx.user.update({
      where: { id: resetRecord.user_id },
      data: { password_digest: passwordDigest },
    });
    await Promise.all(retireOldAccess(tx, resetRecord.user_id));
    return true;
  });
  if (!reset) return NextResponse.json({ message: 'Invalid or expired token.' }, { status: 400 });

  return NextResponse.json({ message: 'Password reset successfully.' });
});

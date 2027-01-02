import { NextResponse } from 'next/server';

import { parseJsonBody } from '@/lib/server/api';
import { hashPassword } from '@/lib/server/passwords';
import { setPixbSessionCookie } from '@/lib/server/cookies';
import { startSession } from '@/lib/server/sessions';
import { getSetupStatus } from '@/lib/server/instance';
import { createInitialAdmin, SetupAlreadyCompletedError } from '@/lib/server/setup';
import { addTakenIdentityErrors } from '@/lib/server/users/account';
import { validateUserCreate } from '@/lib/server/users/validation';
import { withAppRouteLogger } from '@/lib/server/logger';
import {
  checkRateLimit,
  rateLimitResponse,
  getClientIp as getRateLimitIp,
} from '@/lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  const ip = getRateLimitIp(request);
  if (!checkRateLimit(`setup:${ip}`, { maxAttempts: 10, windowMs: 15 * 60 * 1000 })) {
    return rateLimitResponse();
  }

  const status = await getSetupStatus();
  if (!status.required) {
    return NextResponse.json({ message: 'Setup already completed.' }, { status: 409 });
  }

  const body = await parseJsonBody(request);
  const admin = body?.admin || {};
  const settings = body?.settings || {};

  // Only text reaches the database: an object or list would be read as a search filter.
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const input = {
    username: text(admin.username),
    email: text(admin.email),
    password: admin.password,
    password_confirmation: admin.password_confirmation,
    role: 1,
    quota: 0,
  };

  const errors = validateUserCreate(input);

  // No account has the id 0, so every account is compared.
  await addTakenIdentityErrors(
    errors,
    {
      username: input.username,
      email: input.email,
    },
    BigInt(0),
  );

  if (Object.keys(errors).length > 0) {
    return NextResponse.json({ message: 'Validation failed', items: errors }, { status: 422 });
  }

  const passwordDigest = await hashPassword(input.password);
  let user;
  try {
    user = await createInitialAdmin(
      {
        username: input.username,
        email: input.email,
        passwordDigest,
        quota: 0,
      },
      {
        publicUrl: settings.public_url ?? settings.publicUrl ?? '',
      },
    );
  } catch (error) {
    if (error instanceof SetupAlreadyCompletedError) {
      return NextResponse.json({ message: 'Setup already completed.' }, { status: 409 });
    }
    throw error;
  }

  const { token, expiresAt } = await startSession(user.id);
  await setPixbSessionCookie(token, expiresAt, request);

  return NextResponse.json(
    {
      token,
      expires_at: expiresAt.toISOString(),
    },
    { status: 201 },
  );
});

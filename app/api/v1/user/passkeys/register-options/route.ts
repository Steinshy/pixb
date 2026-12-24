import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { parseJsonBody } from '@/lib/server/api';
import { refuseWithoutCurrentPassword } from '@/lib/server/users/currentPassword';
import { getAuthFromRequest } from '@/lib/server/auth';
import { withAppRouteLogger } from '@/lib/server/logger';
import { getRpId, generatePasskeyRegistrationOptions } from '@/lib/server/webauthn';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAppRouteLogger(async (request: Request) => {
  const auth = await getAuthFromRequest();
  if (!auth?.user) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  if (isDemoLocked(auth.user)) return demoLockedResponse();

  // A passkey signs in on its own. Registering one needs a challenge from here, so this is where
  // the password is asked for, before the device makes anything.
  const body = await parseJsonBody<{ current_password?: unknown }>(request);
  const refusal = await refuseWithoutCurrentPassword(auth.user, body?.current_password);
  if (refusal) return refusal;

  // eslint-disable-next-line pixb/bounded-find-many -- one account's passkeys, a handful per user.
  const existingPasskeys = await prisma.passkeyCredential.findMany({
    where: { user_id: auth.user.id },
    select: { credential_id: true },
  });

  const rpId = getRpId(request);
  const options = await generatePasskeyRegistrationOptions({
    userId: auth.user.id.toString(),
    userName: auth.user.username,
    rpId,
    existingCredentialIds: existingPasskeys.map((p) =>
      Buffer.from(p.credential_id).toString('base64url'),
    ),
  });

  // Store challenge
  await prisma.authChallenge.create({
    data: {
      challenge: options.challenge,
      type: 'webauthn_register',
      user_id: auth.user.id,
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
    },
  });

  return NextResponse.json(options);
});

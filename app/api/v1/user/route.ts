import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db/prisma';
import { getAuthFromRequest } from '@/lib/server/auth';
import { getAppUrl } from '@/lib/server/appUrl';
import { serializeUser } from '@/lib/server/serializers/user';
import { withAppRouteLogger } from '@/lib/server/logger';
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireApiAuth,
  validationError,
} from '@/lib/server/api';
import { clearPixbSessionCookie } from '@/lib/server/cookies';
import { isAdmin } from '@/lib/server/roles';
import { updateOwnProfile } from '@/lib/server/users/account';
import { deleteUserData } from '@/lib/server/users/purge';
import { refuseWithoutCurrentPassword } from '@/lib/server/users/currentPassword';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAppRouteLogger(async (request: Request) => {
  const auth = await getAuthFromRequest();
  if (!auth?.user || !auth?.session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.json(serializeUser(auth.user, await getAppUrl(request)), { status: 200 });
});

export const PATCH = withAppRouteLogger(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  if (isDemoLocked(auth.user)) return demoLockedResponse();

  const body = await parseJsonBody<{
    user?: { username?: unknown; email?: unknown };
    current_password?: unknown;
  }>(request);

  // A new email can receive a password reset, so it needs the current password too.
  // Resending the same address (in any letter case, the column is citext) does not.
  const email = body?.user?.email;
  const changesEmail =
    typeof email === 'string' &&
    email !== '' &&
    email.toLowerCase() !== auth.user.email.toLowerCase();
  if (changesEmail) {
    const refusal = await refuseWithoutCurrentPassword(auth.user, body?.current_password);
    if (refusal) return refusal;
  }

  const result = await updateOwnProfile(auth.user.id, body?.user);
  if (result.errors) return validationError(result.errors);

  return jsonOk(serializeUser(result.user, await getAppUrl(request)));
});

export const DELETE = withAppRouteLogger(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  if (isDemoLocked(auth.user)) return demoLockedResponse();
  // Administrators are removed by another one, in Users: an instance never loses its last.
  if (isAdmin(auth.user.role)) return jsonError('Forbidden', 403);

  const body = await parseJsonBody<{ current_password?: unknown }>(request);
  const refusal = await refuseWithoutCurrentPassword(auth.user, body?.current_password);
  if (refusal) return refusal;

  await deleteUserData(auth.user.id);
  // deleteMany: a repeated request finds the account already gone, which is what it asked for.
  await prisma.user.deleteMany({ where: { id: auth.user.id } });
  await clearPixbSessionCookie(request);
  return jsonOk({});
});

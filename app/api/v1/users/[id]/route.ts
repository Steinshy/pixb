import type { NextRequest } from 'next/server';

import { hashPassword } from '@/lib/server/passwords';
import { prisma } from '@/lib/db/prisma';
import { getAppUrl } from '@/lib/server/appUrl';
import { parseRoleValue } from '@/lib/server/roles';
import { validateUserUpdate } from '@/lib/server/users/validation';
import { isLastAdminDemotion } from '@/lib/server/users/adminInvariant';
import { addTakenIdentityErrors, retireOldAccess } from '@/lib/server/users/account';
import { serializeUser } from '@/lib/server/serializers/user';
import { withAppRouteLogger } from '@/lib/server/logger';
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireApiAdmin,
  validationError,
} from '@/lib/server/api';
import { parseBigInt } from '@/lib/utils/parseBigInt';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = withAppRouteLogger(
  async (request: NextRequest | Request, context: { params: Promise<{ id: string }> }) => {
    const auth = await requireApiAdmin(request);
    if (auth instanceof Response) return auth;

    if (!context?.params) {
      return jsonError('Invalid route parameters', 400);
    }

    const body = await parseJsonBody<{ user?: Record<string, unknown> }>(request);
    const input = body?.user || {};
    const errors = validateUserUpdate(input);
    const { id } = await context.params;
    const userId = parseBigInt(id);
    if (!userId) {
      return jsonError('Invalid user id', 400);
    }

    await addTakenIdentityErrors(
      errors,
      {
        username: input.username ? String(input.username) : undefined,
        email: input.email ? String(input.email) : undefined,
      },
      userId,
    );
    if (Object.keys(errors).length > 0) {
      return validationError(errors);
    }

    const updates: Record<string, unknown> = {};

    if (input.username) updates.username = String(input.username);
    if (input.email) updates.email = String(input.email);
    if (input.role !== undefined) {
      // validateUserUpdate has already rejected roles that do not parse.
      const parsedRole = parseRoleValue(input.role) as number;
      if (await isLastAdminDemotion(userId, parsedRole)) {
        return jsonError('Cannot demote the last admin.', 409);
      }
      updates.role = parsedRole;
    }
    if (input.quota !== undefined) updates.quota = Number(input.quota);
    if (input.password) {
      updates.password_digest = await hashPassword(String(input.password));
    }

    // Someone changing their own password here stays signed in and keeps their API keys, as they
    // do in Settings. For anyone else this is a reset.
    const keepSessionId = auth.user.id === userId ? auth.session.id : undefined;
    const [user] = await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: updates }),
      ...(input.password ? retireOldAccess(prisma, userId, keepSessionId) : []),
    ]);

    return jsonOk(serializeUser(user, await getAppUrl(request)));
  },
);

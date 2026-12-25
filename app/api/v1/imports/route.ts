import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { jsonOk, requireApiAuth } from '@/lib/server/api';
import { isDemoLocked } from '@/lib/server/demo';
import { encrypt } from '@/lib/server/encryption';
import { openImmich } from '@/lib/server/imports/access';
import { dropImport, wakeImports } from '@/lib/server/imports/worker';
import { getInstanceSettings } from '@/lib/server/instance';
import { RELEASED } from '@/lib/server/lease';
import { withAppRouteLogger } from '@/lib/server/logger';
import { serializeImport } from '@/lib/server/serializers/import';
import type { ImportsResponse } from '@/types/import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function current(user: { id: bigint; role: number }): Promise<ImportsResponse> {
  const [{ immichUrl }, row] = await Promise.all([
    getInstanceSettings(),
    prisma.import.findUnique({ where: { user_id: user.id } }),
  ]);
  return {
    immichUrl: isDemoLocked(user) ? '' : immichUrl,
    import: row && serializeImport(row),
  };
}

export const GET = withAppRouteLogger(async (request) => {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  return jsonOk(await current(auth.user));
});

/** Starts one, in place of the last one. */
export const POST = withAppRouteLogger(async (request) => {
  const access = await openImmich(request, 'start');
  if (access instanceof Response) return access;
  const { userId: user_id, address, key } = access;
  try {
    const [, row] = await prisma.$transaction([
      prisma.import.deleteMany({ where: { user_id, state: { not: 'running' } } }),
      prisma.import.create({ data: { user_id, source: 'immich', address, secret: encrypt(key) } }),
    ]);
    wakeImports();
    return jsonOk({ import: serializeImport(row) }, 201);
  } catch (error) {
    // The database keeps one import per person, and a running one was not cleared away.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      return Response.json(
        { message: 'An import is already running', code: 'importRunning' },
        { status: 409 },
      );
    throw error;
  }
});

/** Cancels a running import, or clears the result of a finished one. */
export const DELETE = withAppRouteLogger(async (request) => {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  const user_id = auth.user.id;
  const { count } = await prisma.import.updateMany({
    where: { user_id, state: 'running' },
    data: { ...RELEASED, state: 'cancelled', secret: null, finished_at: new Date() },
  });
  if (count) await dropImport(user_id);
  else await prisma.import.deleteMany({ where: { user_id } });
  return jsonOk(await current(auth.user));
});

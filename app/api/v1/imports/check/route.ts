import { jsonOk } from '@/lib/server/api';
import { openImmich, refusal } from '@/lib/server/imports/access';
import { ImmichError } from '@/lib/server/imports/immich';
import { withAppRouteLogger } from '@/lib/server/logger';
import type { ImmichCheck } from '@/types/import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What a key gives access to. Nothing is stored. */
export const POST = withAppRouteLogger(async (request) => {
  const access = await openImmich(request, 'check');
  if (access instanceof Response) return access;
  const { version, bytesUsed, albums } = access.immich;
  try {
    return jsonOk<ImmichCheck>({ version, albums: (await albums()).length, bytesUsed });
  } catch (error) {
    if (error instanceof ImmichError) return refusal(error);
    throw error;
  }
});

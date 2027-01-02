import { getInstanceSettings, updateInstanceSettings } from '@/lib/server/instance';
import { jsonOk, requireApiAdmin, jsonError, parseJsonBody } from '@/lib/server/api';
import { isDemoVisitor } from '@/lib/server/demo';
import { refusal } from '@/lib/server/imports/access';
import { ImmichError } from '@/lib/server/imports/immich';
import { demoInstanceSettings } from '@/lib/server/demoSamples';
import { getAppUrl } from '@/lib/server/appUrl';
import { withAppRouteLogger } from '@/lib/server/logger';
export const GET = withAppRouteLogger(async (request: Request) => {
  if (await isDemoVisitor(request)) {
    return jsonOk({ settings: demoInstanceSettings(await getAppUrl(request)) });
  }
  const auth = await requireApiAdmin(request);
  if (auth instanceof Response) return auth;
  return jsonOk({ settings: await getInstanceSettings() });
});
export const PATCH = withAppRouteLogger(async (request: Request) => {
  const auth = await requireApiAdmin(request);
  if (auth instanceof Response) return auth;
  const body = await parseJsonBody(request);
  if (!body?.settings) return jsonError('Invalid input', 422);
  try {
    return jsonOk({ settings: await updateInstanceSettings(body.settings) });
  } catch (error) {
    if (error instanceof ImmichError) return refusal(error);
    return jsonError('Invalid input', 422);
  }
});

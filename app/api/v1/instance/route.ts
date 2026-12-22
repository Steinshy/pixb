import { getInstanceSettings, updateInstanceSettings } from '@/lib/server/instance';
import { jsonOk, requireApiAdmin, jsonError } from '@/lib/server/api';
import { isDemoVisitor } from '@/lib/server/demo';
import { demoInstanceSettings } from '@/lib/server/demoSamples';
import { getAppUrl } from '@/lib/server/appUrl';
export async function GET(request: Request) {
  if (await isDemoVisitor(request)) {
    return jsonOk({ settings: demoInstanceSettings(await getAppUrl(request)) });
  }
  const auth = await requireApiAdmin(request);
  if (auth instanceof Response) return auth;
  return jsonOk({ settings: await getInstanceSettings() });
}
export async function PATCH(request: Request) {
  const auth = await requireApiAdmin(request);
  if (auth instanceof Response) return auth;
  const body = await request.json().catch(() => null);
  if (!body?.settings) return jsonError('Invalid input', 422);
  try {
    return jsonOk({ settings: await updateInstanceSettings(body.settings) });
  } catch {
    return jsonError('Invalid input', 422);
  }
}

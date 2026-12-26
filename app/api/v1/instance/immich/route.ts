import { jsonOk, parseJsonBody, requireApiAdmin, validationError } from '@/lib/server/api';
import { refusal } from '@/lib/server/imports/access';
import { immichAddress, ImmichError, immichVersion } from '@/lib/server/imports/immich';

/** Tries an Immich address before it is saved. */
export async function POST(request: Request) {
  const auth = await requireApiAdmin(request);
  if (auth instanceof Response) return auth;
  const body = await parseJsonBody<Record<string, unknown>>(request);
  if (typeof body?.address !== 'string' || !body.address.trim())
    return validationError({ address: ['is required'] });
  try {
    const address = immichAddress(body.address);
    return jsonOk({ address, version: await immichVersion(address, request.signal) });
  } catch (error) {
    if (error instanceof ImmichError) return refusal(error);
    throw error;
  }
}

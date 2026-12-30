import { getTusServer, uploadedFile } from '@/lib/server/tusServer';
import { withAppRouteLogger } from '@/lib/server/logger';
import { withTusActivity } from '@/lib/server/tusActivity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  return withTusActivity(req, async (protectedRequest) => {
    const tusServer = await getTusServer();
    const response = await tusServer.handleWeb(protectedRequest);
    // The last PATCH names the new file; a client that lost that answer learns it here instead.
    const offset = response.headers.get('Upload-Offset');
    if (req.method === 'HEAD' && offset && offset === response.headers.get('Upload-Length')) {
      const file = await uploadedFile(new URL(req.url).pathname.split('/').pop()!);
      if (file) response.headers.set('X-Pixb-File', file.id.toString());
    }
    return response;
  });
}

const wrappedHandle = withAppRouteLogger(handle);

export async function POST(req: Request) {
  return wrappedHandle(req);
}

export async function PATCH(req: Request) {
  return wrappedHandle(req);
}

export async function HEAD(req: Request) {
  return wrappedHandle(req);
}

export async function OPTIONS(req: Request) {
  return wrappedHandle(req);
}

export async function DELETE(req: Request) {
  return wrappedHandle(req);
}

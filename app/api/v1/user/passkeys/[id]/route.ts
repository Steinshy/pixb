import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { getAuthFromRequest } from '@/lib/server/auth';
import { withAppRouteLogger } from '@/lib/server/logger';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';
import { parseBigInt } from '@/lib/utils/parseBigInt';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = withAppRouteLogger(
  async (_request: Request, context: { params: Promise<{ id: string }> }) => {
    const auth = await getAuthFromRequest();
    if (!auth?.user) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (isDemoLocked(auth.user)) return demoLockedResponse();

    const params = await context?.params;
    const id = params?.id;
    if (!id) {
      return NextResponse.json({ message: 'Not found.' }, { status: 404 });
    }

    const passkeyId = parseBigInt(id);
    if (passkeyId === null) {
      return NextResponse.json({ message: 'Invalid ID.' }, { status: 400 });
    }

    const passkey = await prisma.passkeyCredential.findFirst({
      where: { id: passkeyId, user_id: auth.user.id },
    });

    if (!passkey) {
      return NextResponse.json({ message: 'Not found.' }, { status: 404 });
    }

    await prisma.passkeyCredential.delete({ where: { id: passkeyId } });

    return NextResponse.json({ message: 'Passkey deleted.' });
  },
);

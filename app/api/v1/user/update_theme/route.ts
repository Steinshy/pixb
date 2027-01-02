import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db/prisma';
import { parseJsonBody } from '@/lib/server/api';
import { getAuthFromRequest } from '@/lib/server/auth';
import { getAppUrl } from '@/lib/server/appUrl';
import { serializeUser } from '@/lib/server/serializers/user';
import { withAppRouteLogger } from '@/lib/server/logger';
import { isThemeMode, themeModes } from '@/lib/utils/theme';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = withAppRouteLogger(async (request: Request) => {
  const auth = await getAuthFromRequest();
  if (!auth?.user || !auth?.session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  if (isDemoLocked(auth.user)) return demoLockedResponse();

  const body = await parseJsonBody(request);
  const theme = body?.theme;

  if (!isThemeMode(theme)) {
    return NextResponse.json(
      {
        message: 'Invalid theme',
        items: { theme: ['must be one of: ' + themeModes.join(', ')] },
      },
      { status: 422 },
    );
  }

  const user = await prisma.user.update({
    where: { id: auth.user.id },
    data: { theme },
  });

  return NextResponse.json(serializeUser(user, await getAppUrl(request)), { status: 200 });
});

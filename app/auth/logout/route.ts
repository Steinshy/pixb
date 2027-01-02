import { NextResponse } from 'next/server';
import { serverLogout } from '@/lib/actions/auth';
import { withAppRouteLogger } from '@/lib/server/logger';

export const POST = withAppRouteLogger(async () => {
  await serverLogout();

  return NextResponse.json({ success: true });
});

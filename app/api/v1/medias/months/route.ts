import { NextResponse } from 'next/server';
import { libraryAuth, listLibraryMonths } from '@/lib/server/library';
import { libraryRoute } from '@/lib/server/libraryRoute';
export const GET = libraryRoute(async (request) => {
  const user = await libraryAuth(request);
  return NextResponse.json({
    months: await listLibraryMonths(user.id, new URL(request.url).searchParams),
  });
});

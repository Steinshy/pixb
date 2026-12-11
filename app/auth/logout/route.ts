import { NextResponse } from 'next/server';
import { serverLogout } from '@/lib/actions/auth';

export async function POST() {
  await serverLogout();

  return NextResponse.json({ success: true });
}

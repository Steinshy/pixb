import { NextResponse } from 'next/server';

import { getAuthFromRequest } from '@/lib/server/auth';
import { withAppRouteLogger } from '@/lib/server/logger';
import {
  getSmtpConfig,
  getStoredSmtpTarget,
  parseSmtpInput,
  savedPasswordFate,
  saveSmtpSettings,
} from '@/lib/server/email';
import { validationError, parseJsonBody } from '@/lib/server/api';
import { isDemoVisitor } from '@/lib/server/demo';
import { DEMO_MAIL } from '@/lib/server/demoSamples';
import { mailSender } from '@/lib/utils/validationPatterns';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ADMIN_ROLE = 1;

export const GET = withAppRouteLogger(async () => {
  if (await isDemoVisitor()) return NextResponse.json(DEMO_MAIL);
  const auth = await getAuthFromRequest();
  if (!auth?.user || auth.user.role !== ADMIN_ROLE) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const config = await getSmtpConfig();

  return NextResponse.json({
    host: config?.host || '',
    port: config?.port || 587,
    user: config?.user || '',
    from: config?.from || '',
    secure: config?.secure || false,
    configured: !!config?.host,
  });
});

export const PUT = withAppRouteLogger(async (request: Request) => {
  const auth = await getAuthFromRequest();
  if (!auth?.user || auth.user.role !== ADMIN_ROLE) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const body = await parseJsonBody(request);
  if (!body) {
    return NextResponse.json({ message: 'Invalid request.' }, { status: 400 });
  }

  const input = parseSmtpInput(body);
  // Without a host, email is off and needs no sender.
  if (input.host && !mailSender(input)) return validationError({ from: ['is invalid'] });
  const fate = savedPasswordFate(input, input.pass ? null : await getStoredSmtpTarget());
  if (fate === 'ask') return validationError({ pass: ['is required'] });
  await saveSmtpSettings(fate === 'drop' ? { ...input, pass: '' } : input);

  return NextResponse.json({ message: 'SMTP settings saved.' });
});

import { getAppUrl } from '@/lib/server/appUrl';
import { serializeUser } from '@/lib/server/serializers/user';
import { withAppRouteLogger } from '@/lib/server/logger';
import { jsonOk, parseJsonBody, requireApiAuth, validationError } from '@/lib/server/api';
import { changeOwnPassword } from '@/lib/server/users/account';
import { refuseWithoutCurrentPassword } from '@/lib/server/users/currentPassword';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PasswordChangeBody = {
  current_password?: unknown;
  password?: unknown;
  password_confirmation?: unknown;
};

export const PATCH = withAppRouteLogger(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if (auth instanceof Response) return auth;
  if (isDemoLocked(auth.user)) return demoLockedResponse();

  const body = await parseJsonBody<PasswordChangeBody>(request);
  const refusal = await refuseWithoutCurrentPassword(auth.user, body?.current_password);
  if (refusal) return refusal;

  const result = await changeOwnPassword(auth.user.id, auth.session.id, body);
  if (result.errors) return validationError(result.errors);

  return jsonOk(serializeUser(result.user, await getAppUrl(request)));
});

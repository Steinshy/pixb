'use server';

import { headers } from 'next/headers';

import { getAppUrlFromHeaders } from '@/lib/server/appUrl';
import { getAuthFromRequest } from '@/lib/server/auth';
import { serializeUser } from '@/lib/server/serializers/user';
import { changeOwnPassword, updateOwnProfile } from '@/lib/server/users/account';
import type {
  ErrorObjType,
  PasswordValuesType,
  ProfileValuesType,
  UserResponseType,
} from '@/types';
import { isDemoLocked } from '@/lib/server/demo';

type ActionResult = { data?: UserResponseType; error?: ErrorObjType };

const toActionResult = async (
  result: Awaited<ReturnType<typeof updateOwnProfile>>,
): Promise<ActionResult> => {
  if (result.errors) {
    return {
      error: {
        message: 'Validation failed',
        status: 422,
        items: result.errors as unknown as Record<string, string>,
      },
    };
  }
  const appUrl = await getAppUrlFromHeaders(await headers());
  return { data: serializeUser(result.user, appUrl) as UserResponseType };
};

export const updateProfile = async (profileData: ProfileValuesType): Promise<ActionResult> => {
  const auth = await getAuthFromRequest();
  if (!auth?.user || !auth?.session) {
    return { error: { message: 'Unauthorized', status: 401 } };
  }
  if (isDemoLocked(auth.user))
    return { error: { message: 'Not available in the demo', status: 403 } };
  return toActionResult(await updateOwnProfile(auth.user.id, profileData));
};

export const updatePassword = async (passwordData: PasswordValuesType): Promise<ActionResult> => {
  const auth = await getAuthFromRequest();
  if (!auth?.user || !auth?.session) {
    return { error: { message: 'Unauthorized', status: 401 } };
  }
  if (isDemoLocked(auth.user))
    return { error: { message: 'Not available in the demo', status: 403 } };
  return toActionResult(await changeOwnPassword(auth.user.id, auth.session.id, passwordData));
};

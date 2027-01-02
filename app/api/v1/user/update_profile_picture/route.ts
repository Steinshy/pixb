import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db/prisma';
import { getAuthFromRequest } from '@/lib/server/auth';
import { parseJsonBody, validationError } from '@/lib/server/api';
import { getAppUrl } from '@/lib/server/appUrl';
import { serializeUser } from '@/lib/server/serializers/user';
import {
  storeAvatarDataUrl,
  storeAvatarFile,
  deleteAllUserAvatars,
  assertAvatarDataUrlSize,
  assertAvatarFileSize,
  AvatarTooLargeError,
} from '@/lib/server/avatars/storage';
import { logger, withAppRouteLogger } from '@/lib/server/logger';
import { AVATAR_MAX_BYTES } from '@/lib/utils/avatar';
import { demoLockedResponse, isDemoLocked } from '@/lib/server/demo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REQUEST_OVERHEAD_BYTES = 64 * 1024;
// A picture sent as text grows by a third.
const JSON_MAX_BYTES = Math.ceil(AVATAR_MAX_BYTES / 3) * 4 + REQUEST_OVERHEAD_BYTES;

function assertAvatarRequestSize(request: Request, contentType: string): void {
  const value = request.headers.get('content-length');
  if (!value) return;
  const contentLength = Number(value);
  if (!Number.isFinite(contentLength)) return;
  const limit = contentType.includes('multipart/form-data')
    ? AVATAR_MAX_BYTES + REQUEST_OVERHEAD_BYTES
    : JSON_MAX_BYTES;
  if (contentLength > limit) throw new AvatarTooLargeError();
}

export const POST = withAppRouteLogger(async (request: Request) => {
  try {
    const auth = await getAuthFromRequest();
    if (!auth?.user || !auth?.session) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (isDemoLocked(auth.user)) return demoLockedResponse();

    const contentType = request.headers.get('content-type') || '';
    assertAvatarRequestSize(request, contentType);
    let avatarData: string | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = (form.get('user[avatar]') || form.get('avatar')) as File | null;
      if (!file) {
        return NextResponse.json(
          { message: 'Validation failed', items: { avatar: ['is required'] } },
          { status: 422 },
        );
      }
      assertAvatarFileSize(file);
      await deleteAllUserAvatars(auth.user.id);
      const stored = await storeAvatarFile(file, auth.user.id);
      avatarData = stored.path;
    } else {
      const body = await parseJsonBody(request, JSON_MAX_BYTES);
      // Not a request to remove the picture, which would be lost.
      if (!body && request.body) return validationError({ avatar: ['is invalid'] });
      const avatar = body?.user?.avatar ?? null;
      if (typeof avatar === 'string' && avatar.startsWith('data:')) {
        assertAvatarDataUrlSize(avatar);
        await deleteAllUserAvatars(auth.user.id);
        const stored = await storeAvatarDataUrl(avatar, auth.user.id);
        avatarData = stored.path;
      } else if (typeof avatar === 'string' && avatar) {
        // Only a picture itself: a path or an address would be stored as the file to serve.
        return validationError({ avatar: ['is invalid'] });
      } else {
        await deleteAllUserAvatars(auth.user.id);
        avatarData = null;
      }
    }

    const user = await prisma.user.update({
      where: { id: auth.user.id },
      data: { avatar_data: avatarData },
    });

    return NextResponse.json(serializeUser(user, await getAppUrl(request)), { status: 200 });
  } catch (error) {
    if (error instanceof AvatarTooLargeError) {
      return NextResponse.json(
        { message: 'Validation failed', items: { avatar: ['is too large'] } },
        { status: 413 },
      );
    }
    logger.error({ error }, 'Error updating profile picture');
    return NextResponse.json({ message: 'Failed to update profile picture' }, { status: 500 });
  }
});

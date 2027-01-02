import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: {
    update: vi.fn(),
  },
}));

const authMock = vi.hoisted(() => ({
  getAuthFromRequest: vi.fn(),
}));

const appUrlMock = vi.hoisted(() => ({
  getAppUrl: vi.fn(),
}));

const serializerMock = vi.hoisted(() => ({
  serializeUser: vi.fn(),
}));

const avatarStorageMock = vi.hoisted(() => ({
  AvatarTooLargeError: class AvatarTooLargeError extends Error {},
  assertAvatarDataUrlSize: vi.fn(),
  assertAvatarFileSize: vi.fn(),
  storeAvatarDataUrl: vi.fn(),
  storeAvatarFile: vi.fn(),
  deleteAllUserAvatars: vi.fn(),
}));

const loggerMock = vi.hoisted(() => ({
  error: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));
vi.mock('@/lib/server/auth', () => authMock);
vi.mock('@/lib/server/appUrl', () => appUrlMock);
vi.mock('@/lib/server/serializers/user', () => serializerMock);
vi.mock('@/lib/server/avatars/storage', () => avatarStorageMock);
vi.mock('@/lib/server/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/server/logger')>();
  return { ...actual, logger: loggerMock };
});

function auth(role = 0) {
  return { user: { id: 1n, role }, session: { id: 2n }, payload: {} };
}

describe('avatar profile routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.getAuthFromRequest.mockResolvedValue(auth());
    appUrlMock.getAppUrl.mockResolvedValue('http://localhost');
    serializerMock.serializeUser.mockReturnValue({ data: { id: '1' } });
    avatarStorageMock.storeAvatarDataUrl.mockResolvedValue({ path: '/avatars/data.png' });
    avatarStorageMock.storeAvatarFile.mockResolvedValue({ path: '/avatars/file.png' });
    avatarStorageMock.deleteAllUserAvatars.mockResolvedValue(undefined);
    prismaMock.user.update.mockResolvedValue({ id: 1n });
  });

  it('updates current user picture from data urls, null, and multipart files', async () => {
    const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');

    const dataUrl = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: JSON.stringify({ user: { avatar: 'data:image/png;base64,aaa' } }),
      }),
    );
    const nullAvatar = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: JSON.stringify({ user: { avatar: 123 } }),
      }),
    );
    const form = new FormData();
    form.set('avatar', new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }));
    const file = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: form,
      }),
    );

    expect(dataUrl.status).toBe(200);
    expect(nullAvatar.status).toBe(200);
    expect(file.status).toBe(200);
    expect(avatarStorageMock.storeAvatarDataUrl).toHaveBeenCalled();
    expect(avatarStorageMock.storeAvatarFile).toHaveBeenCalled();
  });

  it.each(['/app/config/secrets.json', 'C:\\secrets.json', 'https://example.com/a.png', 'a.png'])(
    'refuses the address %s as a picture and keeps the current one',
    async (avatar) => {
      const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');
      const response = await profilePicture.POST(
        new Request('http://localhost/api/v1/user/update_profile_picture', {
          method: 'POST',
          body: JSON.stringify({ user: { avatar } }),
        }),
      );
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ items: { avatar: ['is invalid'] } });
      expect(avatarStorageMock.deleteAllUserAvatars).not.toHaveBeenCalled();
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    },
  );

  it('rejects current user avatar errors', async () => {
    const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');
    authMock.getAuthFromRequest.mockResolvedValueOnce(null);
    const unauthorized = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', { method: 'POST' }),
    );

    const emptyForm = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: new FormData(),
      }),
    );

    avatarStorageMock.deleteAllUserAvatars.mockRejectedValueOnce(new Error('disk'));
    const failed = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: JSON.stringify({ user: { avatar: 'data:image/png;base64,aaa' } }),
      }),
    );

    expect(unauthorized.status).toBe(401);
    expect(emptyForm.status).toBe(422);
    expect(failed.status).toBe(500);
  });

  it('rejects oversized avatar inputs before deleting the existing avatar', async () => {
    const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');
    avatarStorageMock.assertAvatarFileSize.mockImplementationOnce(() => {
      throw new avatarStorageMock.AvatarTooLargeError();
    });
    const form = new FormData();
    form.set('avatar', new File(['large'], 'large.png', { type: 'image/png' }));
    const multipart = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: form,
      }),
    );

    avatarStorageMock.assertAvatarDataUrlSize.mockImplementationOnce(() => {
      throw new avatarStorageMock.AvatarTooLargeError();
    });
    const dataUrl = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        body: JSON.stringify({ user: { avatar: 'data:image/png;base64,large' } }),
      }),
    );

    expect(multipart.status).toBe(413);
    expect(dataUrl.status).toBe(413);
    await expect(multipart.json()).resolves.toMatchObject({ items: { avatar: ['is too large'] } });
    expect(avatarStorageMock.deleteAllUserAvatars).not.toHaveBeenCalled();
    expect(avatarStorageMock.storeAvatarFile).not.toHaveBeenCalled();
    expect(avatarStorageMock.storeAvatarDataUrl).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejects an oversized declared request before parsing its body', async () => {
    const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');
    for (const [contentType, contentLength] of [
      ['multipart/form-data; boundary=test', 6 * 1024 * 1024],
      ['application/json', 8 * 1024 * 1024],
    ] as const) {
      const response = await profilePicture.POST(
        new Request('http://localhost/api/v1/user/update_profile_picture', {
          method: 'POST',
          headers: {
            'content-type': contentType,
            'content-length': String(contentLength),
          },
          body: 'not parsed',
        }),
      );
      expect(response.status).toBe(413);
    }
    expect(avatarStorageMock.assertAvatarFileSize).not.toHaveBeenCalled();
    expect(avatarStorageMock.deleteAllUserAvatars).not.toHaveBeenCalled();
  });

  it('keeps the current picture when the JSON cannot be read or is too large', async () => {
    const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');
    for (const body of ['{"user":', JSON.stringify({ user: { avatar: 'a'.repeat(8 << 20) } })]) {
      const response = await profilePicture.POST(
        new Request('http://localhost/api/v1/user/update_profile_picture', {
          method: 'POST',
          body,
        }),
      );
      expect(response.status).toBe(422);
    }
    expect(avatarStorageMock.deleteAllUserAvatars).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('ignores an unreadable content length and clears the picture when no body is sent', async () => {
    const profilePicture = await import('@/app/api/v1/user/update_profile_picture/route');
    const response = await profilePicture.POST(
      new Request('http://localhost/api/v1/user/update_profile_picture', {
        method: 'POST',
        headers: { 'content-length': 'unknown' },
      }),
    );
    expect(response.status).toBe(200);
    expect(avatarStorageMock.deleteAllUserAvatars).toHaveBeenCalledWith(1n);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: { avatar_data: null },
    });
  });
});

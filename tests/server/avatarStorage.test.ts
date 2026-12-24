import { beforeEach, describe, expect, it, vi } from 'vitest';

const fsMock = vi.hoisted(() => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  rm: vi.fn(),
}));

const sharpMock = vi.hoisted(() => {
  const mockSharp = vi.fn(() => ({
    resize: vi.fn().mockReturnThis(),
    webp: vi.fn().mockReturnThis(),
    gif: vi.fn().mockReturnThis(),
    toFile: vi.fn().mockResolvedValue(undefined),
  }));
  return { default: mockSharp };
});

vi.mock('fs/promises', () => fsMock);
vi.mock('sharp', () => sharpMock);
vi.mock('@/lib/server/storagePaths', () => ({
  getAvatarStorageDir: async (userId: bigint) => `/test/storage/${userId}/profile_picture`,
}));

describe('avatar storage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('preserves animated GIF output for every avatar size', async () => {
    const { storeAvatarFile, storeAvatarDataUrl } = await import('@/lib/server/avatars/storage');
    const result = await storeAvatarFile(
      new File(['gif'], 'animated.gif', { type: 'image/gif' }),
      5n,
    );
    expect(result.mimeType).toBe('image/gif');
    expect(result.filename).toMatch(/_large\.gif$/);
    for (const image of sharpMock.default.mock.results) {
      expect(image.value.gif).toHaveBeenCalledOnce();
      expect(image.value.webp).not.toHaveBeenCalled();
    }
    expect((await storeAvatarDataUrl('data:image/gif;base64,Z2lm', 5n)).mimeType).toBe('image/gif');
  });
  it.each([
    ['', ''],
    ['', 'application/unknown'],
    ['', 'image/jpeg'],
  ])('handles missing filename %j and MIME %j', async (name, type) => {
    const { storeAvatarFile } = await import('@/lib/server/avatars/storage');
    expect(await storeAvatarFile(new File(['bytes'], name, { type }), 5n)).toMatchObject({
      mimeType: 'image/webp',
    });
  });
  it('logs failed avatar cleanup without blocking account deletion', async () => {
    const { deleteAllUserAvatars } = await import('@/lib/server/avatars/storage');
    fsMock.rm.mockRejectedValueOnce(new Error('permission denied'));
    await expect(deleteAllUserAvatars(5n)).resolves.toBeUndefined();
  });

  it('stores avatar file', async () => {
    const { storeAvatarFile } = await import('@/lib/server/avatars/storage');
    const file = new File([new Uint8Array([1, 2])], 'avatar.png', { type: 'image/png' });
    const result = await storeAvatarFile(file, 5n);
    expect(result.mimeType).toBe('image/webp'); // Converted to WebP
    expect(result.filename).toMatch(/^[a-f0-9]{32}_large\.webp$/);
    expect(result.path).toMatch(/5[/\\]profile_picture[/\\][a-f0-9]{32}_large\.webp/);
    expect(fsMock.mkdir).toHaveBeenCalled();
    // Should create 3 variants (small, medium, large)
    expect(sharpMock.default).toHaveBeenCalledTimes(3);
  });

  it('accepts a 5 MiB avatar and rejects larger files before image processing', async () => {
    const { storeAvatarFile, AvatarTooLargeError } = await import('@/lib/server/avatars/storage');
    const limit = 5 * 1024 * 1024;
    await expect(
      storeAvatarFile(new File([new Uint8Array(limit)], 'avatar.png'), 5n),
    ).resolves.toBeDefined();
    sharpMock.default.mockClear();

    await expect(
      storeAvatarFile(new File([new Uint8Array(limit + 1)], 'avatar.png'), 5n),
    ).rejects.toBeInstanceOf(AvatarTooLargeError);
    expect(sharpMock.default).not.toHaveBeenCalled();
  });

  it('stores avatar data URL', async () => {
    const { storeAvatarDataUrl } = await import('@/lib/server/avatars/storage');
    const dataUrl = `data:image/png;base64,${Buffer.from('hi').toString('base64')}`;
    const result = await storeAvatarDataUrl(dataUrl, 7n);
    expect(result.filename).toMatch(/^[a-f0-9]{32}_large\.webp$/); // Random hex name with _large suffix and webp extension
    expect(result.path).toMatch(/7[/\\]profile_picture[/\\]/);
    expect(fsMock.mkdir).toHaveBeenCalled();
    // Should create 3 variants (small, medium, large)
    expect(sharpMock.default).toHaveBeenCalledTimes(3);
  });

  it('throws on invalid data URL', async () => {
    const { storeAvatarDataUrl } = await import('@/lib/server/avatars/storage');
    await expect(storeAvatarDataUrl('not-a-data-url', 1n)).rejects.toThrow('Invalid data URL');
  });

  it('checks a data URL size without storing anything', async () => {
    const { assertAvatarDataUrlSize, AvatarTooLargeError } =
      await import('@/lib/server/avatars/storage');
    const small = `data:image/png;base64,${Buffer.from('png').toString('base64')}`;
    const large = `data:image/png;base64,${Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64')}`;
    expect(() => assertAvatarDataUrlSize(small)).not.toThrow();
    expect(() => assertAvatarDataUrlSize(large)).toThrow(AvatarTooLargeError);
    expect(fsMock.writeFile).not.toHaveBeenCalled();
  });

  it('rejects oversized data URLs before decoding or image processing', async () => {
    const { storeAvatarDataUrl, AvatarTooLargeError } =
      await import('@/lib/server/avatars/storage');
    const data = Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64');
    await expect(storeAvatarDataUrl(`data:image/png;base64,${data}`, 1n)).rejects.toBeInstanceOf(
      AvatarTooLargeError,
    );
    expect(sharpMock.default).not.toHaveBeenCalled();
  });

  it('deletes all user avatars', async () => {
    const { deleteAllUserAvatars } = await import('@/lib/server/avatars/storage');
    await deleteAllUserAvatars(5n);
    expect(fsMock.rm).toHaveBeenCalledWith(expect.stringMatching(/5[/\\]profile_picture/), {
      recursive: true,
      force: true,
    });
  });
});

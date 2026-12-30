import { mkdtemp, mkdir, rm, stat, symlink, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const readDirectory = vi.hoisted(() => vi.fn());
const readStat = vi.hoisted(() => vi.fn());
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  readDirectory.mockImplementation(actual.readdir);
  readStat.mockImplementation(actual.stat);
  return { ...actual, readdir: readDirectory, stat: readStat };
});

const prismaMock = vi.hoisted(() => ({
  media: {
    findMany: vi.fn(),
    create: vi.fn(),
  },
  user: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
}));

const storageMock = vi.hoisted(() => ({
  dir: '',
  getMediaStorageDir: vi.fn(async () => storageMock.dir),
}));

const uidMock = vi.hoisted(() => ({
  generateUniqueMediaUid: vi.fn(async () => 'reattached_uid'),
}));

const mediaStorageMock = vi.hoisted(() => ({
  ensureMediaThumbnail: vi.fn(async () => '/tmp/thumb.webp'),
  ensureMediaCover: vi.fn(async () => '/tmp/cover.webp'),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: prismaMock,
}));

// Real derivative-path helpers, so orphan detection follows the same folders the app writes.
vi.mock('@/lib/server/storagePaths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/storagePaths')>()),
  getMediaStorageDir: storageMock.getMediaStorageDir,
}));

vi.mock('@/lib/server/medias/uid', () => uidMock);

vi.mock('@/lib/server/medias/storage', () => mediaStorageMock);

describe('orphan file maintenance', () => {
  let storageDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    storageDir = await mkdtemp(path.join(tmpdir(), 'pixb-orphans-'));
    storageMock.dir = storageDir;

    await mkdir(path.join(storageDir, '1', 'media', 'thumbnails'), { recursive: true });
    await writeFile(path.join(storageDir, '1', 'media', 'live.jpg'), 'live');
    await writeFile(path.join(storageDir, '1', 'media', 'thumbnails', 'live.webp'), 'thumb');
    await writeFile(path.join(storageDir, '1', 'media', 'orphan.png'), 'orphan');
    await writeFile(path.join(storageDir, '1', 'media', 'thumbnails', 'old.webp'), 'old');
    await writeFile(path.join(storageDir, 'loose.bin'), 'loose');

    prismaMock.media.findMany.mockResolvedValue([
      { file_data: path.join(storageDir, '1', 'media', 'live.jpg') },
    ]);
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.user.findFirst.mockResolvedValue({ id: 1n });
    prismaMock.media.create.mockImplementation(async ({ data }) => ({
      id: 9n,
      ...data,
    }));
  });

  afterEach(async () => {
    await rm(storageDir, { recursive: true, force: true });
  });

  it('lists files that are not referenced by media records', async () => {
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles();
    const paths = result.items.map((item) => item.relativePath).sort();

    expect(paths).toEqual(['1/media/orphan.png', '1/media/thumbnails/old.webp', 'loose.bin']);
    expect(result.items.find((item) => item.relativePath === '1/media/orphan.png')).toMatchObject({
      kind: 'media',
      canReattach: true,
      userId: '1',
      reasonKey: 'mediaMissingRecord',
    });
    expect(
      result.items.find((item) => item.relativePath === '1/media/thumbnails/old.webp'),
    ).toMatchObject({
      kind: 'derivative',
      canReattach: false,
      reasonKey: 'previewMissingRecord',
    });
  });

  it("keeps a stored photo's browser preview and lists a stale one as a derivative", async () => {
    await mkdir(path.join(storageDir, '1', 'media', 'previews'), { recursive: true });
    await writeFile(path.join(storageDir, '1', 'media', 'previews', 'live.webp'), 'preview');
    await writeFile(path.join(storageDir, '1', 'media', 'previews', 'gone.webp'), 'stale');
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles();
    const paths = result.items.map((item) => item.relativePath);

    expect(paths).not.toContain('1/media/previews/live.webp');
    expect(
      result.items.find((item) => item.relativePath === '1/media/previews/gone.webp'),
    ).toMatchObject({ kind: 'derivative', canReattach: false });
  });

  it('keeps the pictures of people past the first page', async () => {
    const avatar = path.join(storageDir, '1001', 'profile_picture', 'me.webp');
    await mkdir(path.dirname(avatar), { recursive: true });
    await writeFile(avatar, 'avatar');
    const people = Array.from({ length: 1001 }, (_, index) => ({
      id: BigInt(index + 1),
      avatar_data: index === 1000 ? avatar : path.join(storageDir, 'other.webp'),
    }));
    prismaMock.user.findMany.mockImplementation(
      async ({ where, take }: { where: { id?: { gt: bigint } }; take: number }) =>
        people.filter(({ id }) => !where.id || id > where.id.gt).slice(0, take),
    );
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');
    const paths = (await scanOrphanFiles()).items.map((item) => item.relativePath);
    expect(paths).not.toContain('1001/profile_picture/me.webp');
    expect(paths).toContain('loose.bin');
  });

  it('keeps scanning when the last row of a page is deleted before the next page', async () => {
    const live = path.join(storageDir, '1', 'media', 'live.jpg');
    const rows = Array.from({ length: 1001 }, (_, id) => ({
      id: BigInt(id),
      file_data: id === 1000 ? live : null,
    }));
    prismaMock.media.findMany.mockImplementation(
      async ({ where, take }: { where: { id?: { gt: bigint } }; take: number }) => {
        const page = rows.filter((row) => !where.id || row.id > where.id.gt).slice(0, take);
        if (page.length === take) rows.splice(rows.indexOf(page[take - 1]), 1);
        return page;
      },
    );
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const paths = (await scanOrphanFiles()).items.map((item) => item.relativePath).sort();

    expect(paths).toEqual(['1/media/orphan.png', '1/media/thumbnails/old.webp', 'loose.bin']);
    expect(prismaMock.media.findMany).toHaveBeenCalledTimes(2);
  });

  it.each(['EACCES', 'EIO'])(
    'rejects incomplete scans when reading storage fails with %s',
    async (code) => {
      const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');
      const failure = Object.assign(new Error('Storage directory could not be read'), { code });
      readDirectory.mockRejectedValueOnce(failure);

      await expect(scanOrphanFiles()).rejects.toBe(failure);
    },
  );

  it('tolerates a storage directory disappearing during a scan', async () => {
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');
    readDirectory.mockRejectedValueOnce(
      Object.assign(new Error('Missing directory'), { code: 'ENOENT' }),
    );

    expect(await scanOrphanFiles()).toMatchObject({ items: [], scannedFiles: 0, truncated: false });
  });

  it('rejects an incomplete scan when reading file metadata fails', async () => {
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');
    const failure = Object.assign(new Error('File metadata unavailable'), { code: 'EIO' });
    readStat.mockRejectedValueOnce(failure);

    await expect(scanOrphanFiles()).rejects.toBe(failure);
  });

  it('skips a file deleted between listing and reading its metadata', async () => {
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');
    readStat.mockRejectedValueOnce(Object.assign(new Error('Gone'), { code: 'ENOENT' }));

    const result = await scanOrphanFiles();

    expect(result.items).toHaveLength(2);
  });

  it('ignores empty and out-of-storage references when classifying orphans', async () => {
    const outside = path.join(tmpdir(), 'elsewhere', 'orphan.png');
    prismaMock.media.findMany.mockResolvedValue([{ file_data: null }, { file_data: outside }]);
    prismaMock.user.findMany.mockResolvedValue([{ avatar_data: null }, { avatar_data: outside }]);
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles();

    expect(result.items.map((item) => item.relativePath).sort()).toEqual([
      '1/media/live.jpg',
      '1/media/orphan.png',
      '1/media/thumbnails/live.webp',
      '1/media/thumbnails/old.webp',
      'loose.bin',
    ]);
    expect(result.items.find((item) => item.relativePath === 'loose.bin')).toMatchObject({
      kind: 'unknown',
      canReattach: false,
      userId: null,
      reasonKey: 'unexpectedLayout',
    });
  });

  it('keeps variants of a profile picture stored without a size suffix', async () => {
    const avatarDir = path.join(storageDir, '1', 'profile_picture');
    await mkdir(avatarDir, { recursive: true });
    const avatarPath = path.join(avatarDir, 'avatar.webp');
    await Promise.all([
      writeFile(avatarPath, 'original'),
      writeFile(path.join(avatarDir, 'avatar_medium.webp'), 'medium'),
      writeFile(path.join(avatarDir, 'avatar_small.webp'), 'small'),
    ]);
    prismaMock.user.findMany.mockResolvedValue([{ avatar_data: avatarPath }]);
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles();

    expect(result.items.some((item) => item.relativePath.includes('profile_picture'))).toBe(false);
  });

  it('does not list stored profile picture variants as orphaned', async () => {
    const avatarDir = path.join(storageDir, '1', 'profile_picture');
    await mkdir(avatarDir, { recursive: true });
    const largePath = path.join(avatarDir, 'avatar_large.webp');
    await Promise.all([
      writeFile(largePath, 'large'),
      writeFile(path.join(avatarDir, 'avatar_medium.webp'), 'medium'),
      writeFile(path.join(avatarDir, 'avatar_small.webp'), 'small'),
    ]);
    prismaMock.user.findMany.mockResolvedValue([{ avatar_data: largePath }]);
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles();

    expect(result.items.map((item) => item.relativePath)).not.toEqual(
      expect.arrayContaining([
        '1/profile_picture/avatar_large.webp',
        '1/profile_picture/avatar_medium.webp',
        '1/profile_picture/avatar_small.webp',
      ]),
    );
  });

  it('ignores links and other non-file entries in storage', async ({ skip }) => {
    try {
      await symlink(path.join(storageDir, 'loose.bin'), path.join(storageDir, 'link.bin'));
    } catch (error) {
      // Windows only lets Developer Mode or administrators create symlinks; CI still runs this.
      if ((error as NodeJS.ErrnoException).code === 'EPERM')
        skip('Creating symlinks is not permitted on this machine');
      throw error;
    }
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles();

    expect(result.items.map((item) => item.relativePath)).not.toContain('link.bin');
  });

  it('stops at the scan limit inside a nested directory and reports truncation', async () => {
    const entry = (name: string, directory: boolean) => ({
      name,
      isDirectory: () => directory,
      isFile: () => !directory,
    });
    const many = Array.from({ length: 20_001 }, (_, index) => entry(`f${index}.bin`, false));
    readDirectory
      .mockResolvedValueOnce([entry('9', true), entry('after.bin', false)])
      .mockResolvedValueOnce(many);
    const realStat = readStat.getMockImplementation();
    readStat.mockRejectedValue(Object.assign(new Error('Gone'), { code: 'ENOENT' }));
    const { scanOrphanFiles } = await import('@/lib/server/orphanFiles');

    const result = await scanOrphanFiles().finally(() => readStat.mockImplementation(realStat!));

    expect(result.truncated).toBe(true);
    expect(readDirectory).toHaveBeenCalledTimes(2);
    expect(readStat).toHaveBeenCalledTimes(20_000);
  });

  it('deletes only files that still scan as orphaned', async () => {
    const { deleteOrphanFile } = await import('@/lib/server/orphanFiles');

    await deleteOrphanFile('1/media/orphan.png');

    await expect(stat(path.join(storageDir, '1', 'media', 'orphan.png'))).rejects.toThrow();
    await expect(deleteOrphanFile('1/media/live.jpg')).rejects.toThrow(
      'File is no longer orphaned',
    );
  });

  it('rejects path traversal attempts', async () => {
    const { deleteOrphanFile } = await import('@/lib/server/orphanFiles');

    await expect(deleteOrphanFile('../outside.txt')).rejects.toThrow('Invalid storage path');
    await expect(deleteOrphanFile('/tmp/outside.txt')).rejects.toThrow('Invalid storage path');
  });
});

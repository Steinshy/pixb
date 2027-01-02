import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';

const db = vi.hoisted(() => ({
  collection: { findFirst: vi.fn() },
  collectionMedia: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
  },
  collectionShare: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
  },
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({ prisma: db }));

import { COLLECTION_ORDER } from '@/lib/server/library';
import {
  canAccessCollectionMedia,
  createCollectionUnlockToken,
  createCollectionShare,
  getPublicCollection,
  getPublicCollectionAccess,
  revokeCollectionShare,
  unlockCollection,
  updateCollectionShare,
} from '@/lib/server/collectionShares';

const uid = 'abcdefghijklmnopqrstuv';
const share = {
  id: 8n,
  uid,
  collection_id: 3n,
  user_id: 10n,
  allow_download: true,
  password_digest: null,
  expires_at: null,
};
const media = {
  id: 1n,
  uid: 'private-media-uid',
  upload_id: null,
  filename: 'Trip.jpg',
  mime_type: 'image/jpeg',
  size: 125n,
  file_data: '/private/trip.jpg',
  user_id: 10n,
  created_at: new Date('2026-01-02T00:00:00Z'),
  updated_at: new Date('2026-01-02T00:00:00Z'),
  is_shared: false,
  is_favorite: true,
  captured_at: new Date('2025-08-14T09:30:00Z'),
  timeline_at: new Date('2025-08-14T09:30:00Z'),
  width: 4032,
  height: 3024,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('JWT_SECRET', 'collection-test-secret');
  db.$transaction.mockImplementation(async (fn) => fn(db));
  db.collection.findFirst.mockResolvedValue({ id: 3n, user_id: 10n, share: null });
  db.collectionShare.findUnique.mockResolvedValue(null);
  db.collectionShare.create.mockImplementation(async ({ data }) => ({ ...share, ...data }));
  db.collectionShare.update.mockImplementation(async ({ data }) => ({ ...share, ...data }));
  db.collectionShare.deleteMany.mockResolvedValue({ count: 1 });
  db.collectionMedia.findFirst.mockResolvedValue(null);
  db.collectionMedia.findUnique.mockResolvedValue(null);
  db.collectionMedia.findFirst.mockResolvedValue(null);
});

describe('collection share lifecycle', () => {
  it('creates one owner-scoped link under the advisory lock', async () => {
    const result = await createCollectionShare(10n, 3n);
    expect(db.$executeRaw).toHaveBeenCalledOnce();
    expect(db.collection.findFirst).toHaveBeenCalledWith({
      where: { id: 3n, user_id: 10n },
      include: { share: true },
    });
    expect(result.uid).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(db.collectionShare.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ collection_id: 3n, user_id: 10n }),
    });
  });

  it('returns an existing link without rotating it', async () => {
    db.collection.findFirst.mockResolvedValue({ id: 3n, user_id: 10n, share });
    expect(await createCollectionShare(10n, 3n)).toBe(share);
    expect(db.collectionShare.create).not.toHaveBeenCalled();
  });

  it('never gives two collections the same link', async () => {
    db.collectionShare.findUnique.mockResolvedValueOnce({ id: 9n });
    await createCollectionShare(10n, 3n);
    const [taken, free] = db.collectionShare.findUnique.mock.calls.map(
      ([query]) => query.where.uid,
    );
    expect(free).not.toBe(taken);
    expect(db.collectionShare.create.mock.lastCall![0].data.uid).toBe(free);

    db.collectionShare.create.mockClear();
    db.collectionShare.findUnique.mockResolvedValue({ id: 9n });
    await expect(createCollectionShare(10n, 3n)).rejects.toThrow('Could not generate');
    expect(db.collectionShare.create).not.toHaveBeenCalled();
  });

  it("refuses another person's collection, and settings for a link that is not there", async () => {
    await expect(updateCollectionShare(10n, 3n, { allowDownload: true })).rejects.toMatchObject({
      code: 'collectionNotShared',
      status: 404,
    });
    db.collection.findFirst.mockResolvedValue(null);
    const missing = { code: 'collectionNotFound', status: 404 };
    await expect(createCollectionShare(20n, 3n)).rejects.toMatchObject(missing);
    await expect(updateCollectionShare(20n, 3n, { allowDownload: true })).rejects.toMatchObject(
      missing,
    );
    expect(db.collectionShare.create).not.toHaveBeenCalled();
    expect(db.collectionShare.update).not.toHaveBeenCalled();
  });

  it('updates only explicit boolean download permission', async () => {
    db.collection.findFirst.mockResolvedValue({ id: 3n, user_id: 10n, share });
    expect((await updateCollectionShare(10n, 3n, { allowDownload: false })).allow_download).toBe(
      false,
    );
    await expect(updateCollectionShare(10n, 3n, { allowDownload: 'false' })).rejects.toMatchObject({
      code: 'invalidInput',
      status: 422,
    });
  });

  it('updates expiration and rotates unlocks only when the password changes', async () => {
    db.collection.findFirst.mockResolvedValue({ id: 3n, user_id: 10n, share });
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    await updateCollectionShare(10n, 3n, { expiresAt });
    expect(db.collectionShare.update).toHaveBeenLastCalledWith({
      where: { collection_id: 3n },
      data: { expires_at: new Date(expiresAt) },
    });
    await updateCollectionShare(10n, 3n, { password: 'x' });
    expect(db.collectionShare.update).toHaveBeenLastCalledWith({
      where: { collection_id: 3n },
      data: {
        password_digest: expect.any(String),
      },
    });
    await expect(
      updateCollectionShare(10n, 3n, { expiresAt: new Date(Date.now() - 1).toISOString() }),
    ).rejects.toMatchObject({ code: 'invalidInput', status: 422 });
    await expect(updateCollectionShare(10n, 3n, { password: '' })).rejects.toMatchObject({
      code: 'invalidInput',
      status: 422,
    });
    await expect(
      updateCollectionShare(10n, 3n, { password: 'x'.repeat(129) }),
    ).rejects.toMatchObject({ code: 'invalidInput', status: 422 });
  });

  it('refuses a share update that changes nothing', async () => {
    db.collection.findFirst.mockResolvedValue({ id: 3n, user_id: 10n, share });
    await expect(updateCollectionShare(10n, 3n, {})).rejects.toMatchObject({
      code: 'invalidInput',
      status: 422,
    });
    expect(db.collectionShare.update).not.toHaveBeenCalled();
  });

  it('revokes idempotently while still requiring collection ownership', async () => {
    await revokeCollectionShare(10n, 3n);
    expect(db.collectionShare.deleteMany).toHaveBeenCalledWith({
      where: { collection_id: 3n, user_id: 10n },
    });
    db.collection.findFirst.mockResolvedValue(null);
    await expect(revokeCollectionShare(20n, 3n)).rejects.toMatchObject({ status: 404 });
  });
});

describe('public collection capability', () => {
  it('serializes only collection-scoped links and keeps owner state out', async () => {
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      collection: {
        id: 3n,
        name: 'Quiet trip',
        description: null,
        user_id: 10n,
        _count: { medias: 1 },
        medias: [{ media_id: 1n, media }],
      },
    });
    const result = await getPublicCollection(uid);
    expect(result).toMatchObject({
      uid,
      name: 'Quiet trip',
      count: 1,
      nextCursor: null,
      hasMore: false,
      allowDownload: true,
      description: null,
      cover: null,
      files: [
        {
          id: '1',
          name: 'Trip.jpg',
          dimensions: { width: 4032, height: 3024 },
          links: {
            original: `/c/${uid}/raw/private-media-uid.jpg`,
            download: `/c/${uid}/dl/private-media-uid.jpg`,
            thumbnail: `/c/${uid}/thumb/private-media-uid`,
          },
        },
      ],
    });
    expect(result?.files[0]).not.toHaveProperty('favorite');
    expect(result?.files[0]).not.toHaveProperty('shared');
    expect(result?.files[0]).not.toHaveProperty('collections');
  });

  it('gives a Live Photo the address of its clip, and counts both in its size', async () => {
    const files = [
      { ...media, live_clip: { size: 75n } },
      { ...media, id: 2n, uid: 'still-uid', live_clip: null },
    ];
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      collection: {
        name: 'Quiet trip',
        description: null,
        _count: { medias: 2 },
        medias: files.map((file) => ({ media_id: file.id, media: file })),
      },
    });
    const shared = (await getPublicCollection(uid))?.files;
    expect(shared?.map(({ size, links }) => [size, links.live])).toEqual([
      ['200', `/c/${uid}/live/private-media-uid`],
      ['125', null],
    ]);
  });

  it('omits downloads when disabled and rejects malformed links before querying', async () => {
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      allow_download: false,
      collection: {
        name: 'Quiet trip',
        description: null,
        _count: { medias: 1 },
        medias: [{ media_id: 1n, media }],
      },
    });
    expect((await getPublicCollection(uid))?.files[0].links.download).toBeNull();
    db.collectionShare.findUnique.mockClear();
    expect(await getPublicCollection('bad/link')).toBeNull();
    expect(await getPublicCollection(uid, 'not-a-cursor')).toBeNull();
    expect(db.collectionShare.findUnique).not.toHaveBeenCalled();
  });

  it('pages in the owner newest-first order with the media id breaking ties', async () => {
    const newest = new Date('2026-03-01T00:00:00Z');
    const rows = Array.from({ length: 31 }, (_, index) => ({
      media_id: BigInt(100 - index),
      position: null,
      media: {
        ...media,
        id: BigInt(100 - index),
        // Two files share the boundary capture time, so the media id must break the tie. Upload
        // times run the other way: only the timeline decides the order.
        timeline_at: new Date(newest.getTime() - Math.min(index, 29) * 1000),
        created_at: new Date(newest.getTime() + index * 1000),
      },
    }));
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      collection: {
        name: 'Quiet trip',
        description: null,
        _count: { medias: rows.length },
        medias: rows,
      },
    });
    const first = await getPublicCollection(uid);
    expect(first?.files.map((file) => file.id)).toEqual(
      rows.slice(0, 30).map((row) => row.media_id.toString()),
    );
    expect(db.collectionShare.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          collection: expect.objectContaining({
            include: expect.objectContaining({
              medias: expect.objectContaining({
                orderBy: COLLECTION_ORDER,
              }),
            }),
          }),
        }),
      }),
    );
    expect(first?.nextCursor).toEqual(expect.any(String));
    const boundary = rows[29];
    await getPublicCollection(uid, first?.nextCursor);
    expect(db.collectionShare.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          collection: expect.objectContaining({
            include: expect.objectContaining({
              medias: expect.objectContaining({
                take: 31,
                where: {
                  media: { deleted_at: null },
                  position: null,
                  OR: [
                    { media: { timeline_at: { lt: boundary.media.timeline_at } } },
                    {
                      media: { timeline_at: boundary.media.timeline_at },
                      media_id: { lt: boundary.media_id },
                    },
                  ],
                },
              }),
            }),
          }),
        }),
      }),
    );
  });

  it('goes on after the last file of an arranged page, then with files never placed', async () => {
    const rows = Array.from({ length: 31 }, (_, index) => ({
      media_id: BigInt(index + 1),
      position: index + 1,
      media: { ...media, id: BigInt(index + 1) },
    }));
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      collection: { name: 'Trip', description: null, _count: { medias: 31 }, medias: rows },
    });
    const first = await getPublicCollection(uid);
    await getPublicCollection(uid, first?.nextCursor);
    const { include } = db.collectionShare.findUnique.mock.lastCall![0];
    expect(include.collection.include.medias.where).toEqual({
      media: { deleted_at: null },
      OR: [{ position: { gt: 30 } }, { position: null }],
    });
  });

  it('rejects malformed and old-format cursors before querying', async () => {
    const oldFormat = Buffer.from(JSON.stringify([7, '29', '30'])).toString('base64url');
    const [half, huge] = [1.5, 2 ** 31].map((position) =>
      Buffer.from(JSON.stringify([1, '30', position])).toString('base64url'),
    );
    const negative = Buffer.from(JSON.stringify([-1, '30'])).toString('base64url');
    for (const cursor of [
      oldFormat,
      negative,
      half,
      huge,
      'not base64!',
      Buffer.from('{').toString('base64url'),
    ])
      expect(await getPublicCollectionAccess(uid, cursor)).toBeNull();
    expect(db.collectionShare.findUnique).not.toHaveBeenCalled();
  });

  const available = (coverId: bigint | null = null) =>
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      collection: {
        name: 'A collection title',
        description: 'A small note',
        cover_media_id: coverId,
        _count: { medias: 1 },
        medias: [{ media_id: 1n, media }],
      },
    });
  const video = { ...media, id: 2n, uid: 'clip', filename: 'Clip.mp4', mime_type: 'video/mp4' };

  it('shows a chosen picture cover as the banner and embeds it in link previews', async () => {
    available(1n);
    db.collectionMedia.findUnique.mockResolvedValue({ media });
    expect(await getPublicCollection(uid)).toMatchObject({
      name: 'A collection title',
      description: 'A small note',
      cover: `/c/${uid}/raw/private-media-uid.jpg`,
      preview: {
        id: '1',
        kind: 'image',
        links: { original: `/c/${uid}/raw/private-media-uid.jpg` },
      },
    });
    expect(db.collectionMedia.findUnique).toHaveBeenCalledWith({
      where: { collection_id_media_id: { collection_id: 3n, media_id: 1n } },
      include: { media: true },
    });
    expect(db.collectionMedia.findFirst).not.toHaveBeenCalled();
  });

  it('previews the first picture instead of a chosen cover that was deleted', async () => {
    available(1n);
    db.collectionMedia.findUnique.mockResolvedValue({
      media: { ...media, deleted_at: new Date() },
    });
    db.collectionMedia.findFirst.mockResolvedValueOnce({ media: { ...media, id: 5n } });
    expect(await getPublicCollection(uid)).toMatchObject({ cover: null, preview: { id: '5' } });
  });

  it('gives a file without a picture no thumbnail', async () => {
    const zip = { ...media, filename: 'all.zip', mime_type: 'application/zip' };
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      collection: {
        name: 'Files',
        description: null,
        _count: { medias: 1 },
        medias: [{ media_id: 1n, media: zip }],
      },
    });
    expect((await getPublicCollection(uid))?.files[0].links.thumbnail).toBeNull();
  });

  it('makes no unlock cookie without a secret to sign it', () => {
    vi.stubEnv('JWT_SECRET', '');
    expect(() => createCollectionUnlockToken(uid, 'digest')).toThrow('JWT_SECRET is required');
  });

  it('shows nothing when the link is removed or locked while it opens', async () => {
    db.collectionShare.findUnique.mockResolvedValueOnce(share).mockResolvedValueOnce(null);
    expect(await getPublicCollectionAccess(uid)).toBeNull();
    db.collectionShare.findUnique
      .mockResolvedValueOnce(share)
      .mockResolvedValueOnce({ ...share, expires_at: new Date(0) });
    expect(await getPublicCollectionAccess(uid)).toEqual({ state: 'expired' });
  });

  it('shows a chosen HEIC cover through its browser preview', async () => {
    available(1n);
    const heic = { ...media, uid: 'photo', filename: 'IMG_0001.HEIC', mime_type: 'image/heic' };
    db.collectionMedia.findUnique.mockResolvedValue({ media: heic });
    expect(await getPublicCollection(uid)).toMatchObject({
      cover: `/c/${uid}/preview/photo`,
      preview: {
        kind: 'image',
        links: { original: `/c/${uid}/raw/photo.heic`, preview: `/c/${uid}/preview/photo` },
      },
    });
  });

  it('uses a chosen video cover as a poster banner and a playable preview', async () => {
    available(2n);
    db.collectionMedia.findUnique.mockResolvedValue({ media: video });
    expect(await getPublicCollection(uid)).toMatchObject({
      cover: `/c/${uid}/cover/clip`,
      preview: { kind: 'video', links: { original: `/c/${uid}/raw/clip.mp4` } },
    });
  });

  it('previews the first picture, else the first video, without adding a banner', async () => {
    available();
    db.collectionMedia.findFirst.mockResolvedValueOnce({ media });
    expect(await getPublicCollection(uid)).toMatchObject({ cover: null, preview: { id: '1' } });
    expect(db.collectionMedia.findFirst).toHaveBeenCalledWith({
      where: {
        collection_id: 3n,
        media: {
          deleted_at: null,
          mime_type: { startsWith: 'image/' },
          NOT: { mime_type: 'image/svg+xml' },
        },
      },
      orderBy: COLLECTION_ORDER,
      select: { media: true },
    });

    db.collectionMedia.findFirst
      .mockReset()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ media: video });
    expect(await getPublicCollection(uid)).toMatchObject({
      cover: null,
      preview: { id: '2', kind: 'video' },
    });
    expect(db.collectionMedia.findFirst).toHaveBeenLastCalledWith({
      where: {
        collection_id: 3n,
        media: { deleted_at: null, mime_type: { startsWith: 'video/' } },
      },
      orderBy: COLLECTION_ORDER,
      select: { media: true },
    });

    db.collectionMedia.findFirst.mockReset().mockResolvedValue(null);
    expect(await getPublicCollection(uid)).toMatchObject({ cover: null, preview: null });
  });

  it('falls back to the automatic preview when the chosen cover is no longer a picture', async () => {
    available(1n);
    db.collectionMedia.findUnique.mockResolvedValue({
      media: { ...media, mime_type: 'application/pdf' },
    });
    db.collectionMedia.findFirst.mockResolvedValueOnce({ media: video });
    expect(await getPublicCollection(uid)).toMatchObject({ cover: null, preview: { id: '2' } });
  });

  it('authorizes only exact live membership and enforces download permission', async () => {
    db.collectionShare.findFirst.mockResolvedValue(share);
    expect(await canAccessCollectionMedia(uid, media, false)).toBe(true);
    expect(db.collectionShare.findFirst).toHaveBeenLastCalledWith({
      where: {
        uid,
        user_id: 10n,
        collection: { medias: { some: { media_id: 1n, user_id: 10n } } },
      },
      select: { uid: true, password_digest: true, expires_at: true },
    });
    await canAccessCollectionMedia(uid, media, true);
    expect(db.collectionShare.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ allow_download: true }) }),
    );
    db.collectionShare.findFirst.mockResolvedValue(null);
    expect(await canAccessCollectionMedia(uid, media, false)).toBe(false);
  });

  it('does not query or expose collection metadata until the password is unlocked', async () => {
    const protectedShare = {
      ...share,
      password_digest: await bcrypt.hash('quiet-passphrase', 4),
    };
    db.collectionShare.findUnique.mockResolvedValue(protectedShare);
    expect(await getPublicCollectionAccess(uid)).toEqual({ state: 'passwordRequired' });
    expect(db.collectionShare.findUnique).toHaveBeenCalledOnce();

    db.collectionShare.findUnique
      .mockReset()
      .mockResolvedValueOnce(protectedShare)
      .mockResolvedValueOnce({
        ...protectedShare,
        collection: {
          name: 'Quiet trip',
          description: null,
          _count: { medias: 0 },
          medias: [],
        },
      });
    const token = createCollectionUnlockToken(uid, protectedShare.password_digest);
    expect(await getPublicCollectionAccess(uid, null, token)).toMatchObject({
      state: 'available',
      collection: { name: 'Quiet trip' },
    });
  });

  it('blocks expired shares and retires unlocks whenever the password is set again', async () => {
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      expires_at: new Date(Date.now() - 1),
    });
    expect(await getPublicCollectionAccess(uid)).toEqual({ state: 'expired' });

    // Saving the very same password again still produces a new hash (fresh salt).
    const before = await bcrypt.hash('quiet-passphrase', 4);
    const after = await bcrypt.hash('quiet-passphrase', 4);
    expect(after).not.toBe(before);
    const oldUnlock = createCollectionUnlockToken(uid, before);
    db.collectionShare.findFirst.mockResolvedValue({ ...share, password_digest: before });
    expect(await canAccessCollectionMedia(uid, media, false, oldUnlock)).toBe(true);
    db.collectionShare.findFirst.mockResolvedValue({ ...share, password_digest: after });
    expect(await canAccessCollectionMedia(uid, media, false, oldUnlock)).toBe(false);
    expect(
      await canAccessCollectionMedia(uid, media, false, createCollectionUnlockToken(uid, after)),
    ).toBe(true);
    // An unlock for one share never opens another share with the same password hash.
    expect(
      await canAccessCollectionMedia(
        uid,
        media,
        false,
        createCollectionUnlockToken('zyxwvutsrqponmlkjihgfe', after),
      ),
    ).toBe(false);
  });

  it('rejects malformed, expired and old-format unlock tokens', async () => {
    const digest = await bcrypt.hash('quiet-passphrase', 4);
    db.collectionShare.findFirst.mockResolvedValue({ ...share, password_digest: digest });
    const valid = createCollectionUnlockToken(uid, digest);
    const [, expiration, signature] = valid.split('.');
    for (const token of [
      `v1.0.${expiration}.${signature}`,
      `v2.${expiration}`,
      `v2.${expiration}.${signature}.extra`,
      `v2.soon.${signature}`,
      `v2.${expiration}.${signature.slice(1)}`,
      createCollectionUnlockToken(uid, digest, new Date(Date.now() - 1000)),
    ])
      expect(await canAccessCollectionMedia(uid, media, false, token)).toBe(false);
    expect(await canAccessCollectionMedia(uid, media, false, valid)).toBe(true);
  });

  it('verifies passwords without revealing whether a wrong password or link was used', async () => {
    const digest = await bcrypt.hash('quiet-passphrase', 4);
    db.collectionShare.findUnique.mockResolvedValue({
      ...share,
      password_digest: digest,
    });
    expect(await unlockCollection(uid, 'wrong-passphrase')).toEqual({ state: 'invalid' });
    expect(await unlockCollection(uid, 'quiet-passphrase')).toMatchObject({
      state: 'unlocked',
      token: createCollectionUnlockToken(uid, digest),
    });
  });

  it('opens with either form of an accented password', async () => {
    const digest = await bcrypt.hash('caf\u00e9 tranquille', 4);
    db.collectionShare.findUnique.mockResolvedValue({ ...share, password_digest: digest });
    expect(await unlockCollection(uid, 'cafe\u0301 tranquille')).toMatchObject({
      state: 'unlocked',
    });
    expect(await unlockCollection(uid, 'cafe tranquille')).toEqual({ state: 'invalid' });
  });
});

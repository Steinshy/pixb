import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  root: '',
  user: { id: 10n } as { id: bigint } | null,
  medias: [] as {
    id: bigint;
    uid: string;
    user_id: bigint;
    filename: string;
    file_data: string;
    mime_type: string;
    timeline_at: Date;
    live_clip?: { uid: string; filename: string; file_data: string };
  }[],
  collection: vi.fn(),
  share: vi.fn(),
  findMany: vi.fn(),
  linksOpen: true,
}));
vi.mock('@/lib/server/auth', () => ({
  getAuthFromRequest: async () => state.user && { user: state.user, session: { id: 1n } },
  getApiKeyFromRequest: async () => null,
  apiKeyHasScope: () => true,
}));
vi.mock('@/lib/server/demo', () => ({
  demoBrowseOnly: () => false,
  shareLinksOpen: async () => state.linksOpen,
}));
vi.mock('@/lib/server/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/lib/server/storagePaths', async (original) => ({
  ...(await original<typeof import('@/lib/server/storagePaths')>()),
  getMediaStorageDir: async () => state.root,
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    media: {
      findMany: state.findMany,
      findFirst: async ({ where }: { where: { uid: string } }) =>
        state.medias.find((media) => media.uid === where.uid) ?? null,
    },
    collection: { findFirst: state.collection },
    collectionShare: { findUnique: state.share },
  },
}));

import { GET, HEAD, POST } from '@/app/api/v1/medias/download/route';
import { GET as collectionGet } from '@/app/api/v1/collections/[id]/download/route';
import { GET as sharedGet } from '@/app/(recipient)/c/[uid]/download/route';
import {
  collectionUnlockCookieName,
  createCollectionUnlockToken,
} from '@/lib/server/collectionShares';

const none = { params: Promise.resolve({}) };
const uid = 'abcdefghijklmnopqrstuv';
const base = 'https://pixb.test';

async function store(count: number) {
  state.medias = await Promise.all(
    Array.from({ length: count }, async (_, index) => {
      const file = path.join(state.root, `${index + 1}.txt`);
      await writeFile(file, `file ${index + 1}`);
      return {
        id: BigInt(index + 1),
        uid: `uid-${index + 1}`,
        user_id: 10n,
        filename: 'note.txt',
        file_data: file,
        mime_type: 'text/plain',
        timeline_at: new Date(2026, 0, 1),
      };
    }),
  );
}
const prepare = (body: unknown) =>
  POST(new Request(`${base}/api`, { method: 'POST', body: JSON.stringify(body) }), none);
async function ticketFor(body: unknown): Promise<string> {
  return base + ((await (await prepare(body)).json()) as { url: string }).url;
}

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', 'test-secret');
  state.root = await mkdtemp(path.join(tmpdir(), 'pixb-download-'));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(state.root, { recursive: true, force: true });
});
beforeEach(async () => {
  vi.clearAllMocks();
  state.user = { id: 10n };
  state.linksOpen = true;
  // Applies the same id filters the database would, so paging and selections are real.
  state.findMany.mockImplementation(
    async ({
      where,
      take,
    }: {
      where: { AND: [{ id?: { in: bigint[] } }, { id: { gt: bigint } }] };
      take: number;
    }) =>
      state.medias
        .filter(({ id }) => id > where.AND[1].id.gt && (where.AND[0].id?.in.includes(id) ?? true))
        .slice(0, take),
  );
  await store(3);
});

describe('downloading a selection', () => {
  it('refuses an unreadable request', async () => {
    const request = new Request(`${base}/api`, { method: 'POST', body: '{' });
    expect((await POST(request, none)).status).toBe(422);
  });

  it('sends several files as one archive', async () => {
    const url = await ticketFor({ ids: ['1', '3', '3'], name: 'Été' });
    const head = await HEAD(new Request(url, { method: 'HEAD' }), none);
    expect(await head.text()).toBe('');
    const response = await GET(new Request(url), none);
    const body = Buffer.from(await response.arrayBuffer());
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename*=UTF-8''${encodeURIComponent('Été.zip')}`,
    );
    expect(head.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('x-pixb-missing-files')).toBe('0');
    expect(body.toString('latin1')).toContain('file 1');
    expect(body.toString('latin1')).toContain('note (2).txt');
    expect(body.toString('latin1')).not.toContain('file 2');
  });

  it('sends a single file as itself', async () => {
    const response = await GET(new Request(await ticketFor({ ids: ['2'] })), none);
    expect(response.headers.get('content-type')).toBe('text/plain');
    expect(response.headers.get('content-disposition')).toContain('note.txt');
    expect(await response.text()).toBe('file 2');
  });

  describe('with a Live Photo', () => {
    beforeEach(async () => {
      const clip = path.join(state.root, 'clip.mov');
      await writeFile(clip, 'moving part');
      Object.assign(state.medias[0], {
        filename: 'Renamed.heic',
        live_clip: { uid: 'clip', filename: 'IMG_0001.MOV', file_data: clip },
      });
    });
    const read = async (response: Response) =>
      Buffer.from(await response.arrayBuffer()).toString('latin1');

    it('holds both originals, the clip named after its photo', async () => {
      const response = await GET(new Request(await ticketFor({ ids: ['1', '2'] })), none);
      expect(response.headers.get('x-pixb-missing-files')).toBe('0');
      const body = await read(response);
      for (const part of ['Renamed.heic', 'file 1', 'Renamed.MOV', 'moving part', 'file 2'])
        expect(body).toContain(part);
    });
    it('is an archive even on its own', async () => {
      const response = await GET(new Request(await ticketFor({ ids: ['1'] })), none);
      expect(response.headers.get('content-type')).toBe('application/zip');
    });
    it('says when the clip is gone, and still gives the photo', async () => {
      const url = await ticketFor({ ids: ['1'] });
      await rm(state.medias[0].live_clip!.file_data);
      const response = await GET(new Request(url), none);
      expect(response.headers.get('x-pixb-missing-files')).toBe('1');
      expect(await response.text()).toBe('file 1');
    });
  });

  it('reads past one page of files', async () => {
    // Only the last of 501 records, alone on the second page, has no file: missing it proves that
    // page was read, without writing or reading hundreds of files.
    const [media] = state.medias;
    state.medias = Array.from({ length: 501 }, (_, index) => ({
      ...media,
      id: BigInt(index + 1),
      file_data: index === 500 ? path.join(state.root, 'gone.txt') : media.file_data,
    }));
    const url = await ticketFor({ ids: state.medias.map(({ id }) => String(id)) });
    const response = await HEAD(new Request(url, { method: 'HEAD' }), none);
    expect(state.findMany).toHaveBeenCalledTimes(2);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('x-pixb-missing-files')).toBe('1');
  });

  it('counts files that are gone, unreadable or outside the media folder', async () => {
    const url = await ticketFor({ ids: ['1', '2', '3', '99'] });
    await rm(state.medias[0].file_data);
    state.medias[1].file_data = path.join(state.root, '..', 'secret.txt');
    const response = await GET(new Request(url), none);
    expect(response.headers.get('x-pixb-missing-files')).toBe('3');
    expect(await response.text()).toBe('file 3');
    await rm(state.medias[2].file_data);
    expect((await GET(new Request(url), none)).status).toBe(404);
  });

  it('only looks inside the library of the person asking', async () => {
    const url = await ticketFor({ ids: ['1', '2'] });
    await GET(new Request(url), none);
    expect(state.findMany.mock.calls[0][0].where.AND[0]).toMatchObject({ user_id: 10n });
    state.user = { id: 11n };
    expect((await GET(new Request(url), none)).status).toBe(404);
    state.user = null;
    expect((await GET(new Request(url), none)).status).toBe(401);
    expect((await prepare({ ids: ['1'] })).status).toBe(401);
  });

  it('forgets a selection after ten minutes, and the oldest when there are too many', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const url = await ticketFor({ ids: ['1'] });
      vi.advanceTimersByTime(9 * 60 * 1000);
      expect((await GET(new Request(url), none)).status).toBe(200);
      vi.advanceTimersByTime(60 * 1000);
      expect((await GET(new Request(url), none)).status).toBe(404);
      const oldest = await ticketFor({ ids: ['1'] });
      let newest = '';
      for (let index = 0; index < 200; index += 1) newest = await ticketFor({ ids: ['1'] });
      expect((await GET(new Request(oldest), none)).status).toBe(404);
      expect((await GET(new Request(newest), none)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
    expect((await GET(new Request(`${base}/api`), none)).status).toBe(404);
  });

  it.each([
    [null, 422],
    [{ ids: [] }, 422],
    [{ ids: [1] }, 422],
    [{ ids: Array.from({ length: 10_001 }, () => '1') }, 422],
    [{ ids: ['1'], name: 'a/b' }, 422],
    [{ ids: ['nope'] }, 404],
  ])('refuses an invalid selection (case %#)', async (body, status) => {
    expect((await prepare(body)).status).toBe(status);
  });
});

describe('downloading a collection', () => {
  const context = { params: Promise.resolve({ id: '3' }) };
  it('names the archive after the collection', async () => {
    state.collection.mockResolvedValue({ id: 3n, name: 'Trips' });
    const response = await collectionGet(new Request(base), context);
    expect(response.headers.get('content-disposition')).toContain('Trips.zip');
    expect(state.findMany.mock.calls[0][0].where.AND[0]).toEqual({
      user_id: 10n,
      collections: { some: { collection_id: 3n } },
    });
    await response.arrayBuffer();
  });
  it('hides other people’s collections and has nothing to give for an empty one', async () => {
    state.collection.mockResolvedValue(null);
    expect((await collectionGet(new Request(base), context)).status).toBe(404);
    state.collection.mockResolvedValue({ id: 3n, name: 'Trips' });
    state.medias = [];
    expect((await collectionGet(new Request(base), context)).status).toBe(404);
  });
});

describe('downloading a shared collection', () => {
  const share = {
    uid,
    collection_id: 3n,
    user_id: 10n,
    allow_download: true,
    password_digest: null as string | null,
    expires_at: null as Date | null,
    collection: { name: 'Trips' },
  };
  const visit = (cookie?: string, id = uid) =>
    sharedGet(new Request(base, { headers: cookie ? { cookie } : {} }), {
      params: Promise.resolve({ uid: id }),
    });
  beforeEach(() => {
    state.user = null;
  });

  it('works without an account while the link allows it', async () => {
    state.share.mockResolvedValue(share);
    const response = await visit();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toContain('Trips.zip');
    await response.arrayBuffer();
  });
  it.each([
    ['stopped', null],
    ['downloads are off', { ...share, allow_download: false }],
    ['expired', { ...share, expires_at: new Date(2020, 0, 1) }],
    ['locked', { ...share, password_digest: 'digest' }],
  ])('gives nothing when the link is unavailable: %s', async (_, value) => {
    state.share.mockResolvedValue(value);
    expect((await visit()).status).toBe(404);
    expect(state.findMany).not.toHaveBeenCalled();
  });
  it('opens with the password cookie, and not with one from an older password', async () => {
    state.share.mockResolvedValue({ ...share, password_digest: 'digest' });
    const cookie = (digest: string) =>
      `${collectionUnlockCookieName(uid)}=${createCollectionUnlockToken(uid, digest)}`;
    const response = await visit(cookie('digest'));
    expect(response.status).toBe(200);
    await response.arrayBuffer();
    expect((await visit(cookie('older'))).status).toBe(404);
  });
  it('refuses malformed addresses and closed demos', async () => {
    state.share.mockResolvedValue(share);
    expect((await visit(undefined, 'short')).status).toBe(404);
    state.linksOpen = false;
    expect((await visit()).status).toBe(404);
  });
});

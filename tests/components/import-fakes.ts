// The network and the uploader of the import page tests. No app code here: the mocks load this.
import { vi } from 'vitest';
import type { ImportItem } from '@/lib/import/types';
import type { ImportsResponse } from '@/types/import';

export const navigation = { path: '/settings', push: vi.fn() };
export const navigationModule = {
  usePathname: () => navigation.path,
  useRouter: () => ({ push: navigation.push }),
};

export const uploader = {
  /** What happens to each file; a promise that never settles keeps the import running. */
  answer: async (item: ImportItem): Promise<string> => item.key,
  /** Holds back the start of the import. */
  ready: Promise.resolve(),
};
export const hold = () => new Promise<never>(() => {});
export const refuse = (status: number, text: string) => () =>
  Promise.reject(
    new Error(`tus: unexpected response, response code: ${status}, response text: ${text}`),
  );
export const uploaderModule = {
  createImportUploader: async () => {
    await uploader.ready;
    const open = new Set<(cause: Error) => void>();
    return {
      send: (item: ImportItem, _data: Blob, onProgress: (bytes: number) => void) =>
        new Promise<string>((resolve, reject) => {
          open.add(reject);
          onProgress(Math.floor(item.size / 2));
          uploader.answer(item).then(resolve, reject);
        }),
      close: () => open.forEach((reject) => reject(new Error('Import stopped'))),
    };
  },
};

export const library = {
  /** Sizes of the files already there. */
  sizes: [] as number[],
  quota: null as null | { used: number; total: number },
  down: false,
  signedOut: false,
  checkFails: false,
  refuseCollections: false,
  calls: [] as string[],
  /** The Immich server of the instance, and what the server imports from it. */
  immich: { immichUrl: '', import: null } as ImportsResponse,
};
export const quota = () => ({
  used: library.quota?.used ?? 0,
  total: library.quota?.total ?? null,
  unlimited: !library.quota,
  readable_used: '',
  readable_total: null,
  count: 0,
});
export async function server(url: string, { body }: RequestInit = {}) {
  library.calls.push(url);
  if (library.down) throw new TypeError('Failed to fetch');
  if (library.signedOut) return Response.json({ message: 'Unauthorized' }, { status: 401 });
  if (url === '/api/v1/user') return Response.json({ id: '1', attributes: { quota: quota() } });
  if (url === '/api/v1/imports') return Response.json(library.immich);
  if (url === '/api/v1/medias/duplicates') {
    if (library.checkFails) return Response.json({ code: 'invalidInput' }, { status: 422 });
    const { files } = JSON.parse(String(body)) as { files: { size: number }[] };
    return Response.json({
      matches: files.map(({ size }) => (library.sizes.includes(size) ? { id: 'old' } : null)),
    });
  }
  if (library.refuseCollections) return Response.json({ code: 'invalidInput' }, { status: 422 });
  return Response.json({ collections: [], hasMore: false, collection: { id: 'c1' } });
}

export const added = vi.fn();
export class FakeUppy {
  use() {
    return this;
  }
  on() {}
  getFiles() {
    return [];
  }
  addFile(file: { name: string }) {
    added(file.name);
  }
  destroy() {}
}

export function reset() {
  navigation.path = '/settings';
  navigation.push.mockReset();
  added.mockReset();
  uploader.answer = async (item) => item.key;
  uploader.ready = Promise.resolve();
  Object.assign(library, {
    sizes: [],
    quota: null,
    down: false,
    signedOut: false,
    checkFails: false,
    refuseCollections: false,
    calls: [],
    immich: { immichUrl: '', import: null },
  });
}

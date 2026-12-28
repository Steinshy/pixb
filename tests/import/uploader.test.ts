// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImportItem } from '@/lib/import/types';

type Finish = { success: (id: string | null) => void; error: (cause: Error) => void };
const tus = vi.hoisted(() => ({
  options: {} as Record<string, unknown>,
  sending: new Map<string, Finish>(),
  meta: [] as Record<string, unknown>[],
  /** Uploads PixB was asked to delete, as Uppy does when it still follows a removed file. */
  deleted: [] as string[],
  /** Passes on an event as Uppy would. */
  emit: (..._event: unknown[]) => {},
  accept: (_allowed: boolean) => {},
}));
// The real queue with a stand-in for the network, which lets go of a file only after telling so.
vi.mock('@uppy/tus', async () => {
  const { BasePlugin } = await import('@uppy/core');
  return {
    default: class extends BasePlugin<Record<string, unknown>, never, never> {
      constructor(uppy: never, options: Record<string, unknown>) {
        super(uppy, options);
        this.id = 'Tus';
        this.type = 'uploader';
        tus.options = options;
        tus.accept = (allowNewUpload) => this.uppy.setState({ allowNewUpload });
        tus.emit = (...event) => (this.uppy as { emit(...event: unknown[]): void }).emit(...event);
      }
      send = (id: string) =>
        new Promise<void>((resolve) => {
          const file = this.uppy.getFile(id);
          tus.meta.push(file.meta);
          this.uppy.emit('upload-progress', file, {
            uploadStarted: 1,
            bytesUploaded: 2,
            bytesTotal: file.size,
          });
          const removed = (gone: { id: string }) => {
            if (gone.id !== id) return;
            tus.deleted.push(id);
            resolve();
          };
          const finish = (tell: () => void) => {
            tell();
            this.uppy.off('file-removed', removed as never);
            tus.sending.delete(id);
            resolve();
          };
          this.uppy.on('file-removed', removed as never);
          tus.sending.set(id, {
            success: (mediaId) =>
              finish(() =>
                this.uppy.emit('upload-success', this.uppy.getFile(id), {
                  status: 200,
                  body: { xhr: { getResponseHeader: () => mediaId } },
                } as never),
              ),
            error: (cause) =>
              finish(() => this.uppy.emit('upload-error', this.uppy.getFile(id), cause)),
          });
        });
      upload = async (ids: string[]) => void (await Promise.all(ids.map(this.send)));
      install() {
        this.uppy.setState({
          capabilities: { ...this.uppy.getState().capabilities, individualCancellation: true },
        });
        this.uppy.addUploader(this.upload);
      }
      uninstall() {
        this.uppy.removeUploader(this.upload);
      }
    },
  };
});
import { createImportUploader } from '@/components/shelf/imports/importUploader';

const item: ImportItem = {
  key: 'Takeout/Photos/IMG_1.jpg',
  name: 'IMG_1.jpg',
  size: 5,
  crc32: 7,
  open: async () => new Blob(['bytes']),
  captured: '2019-05-04T10:00:00.000Z',
  modified: '2020-01-02T03:04:05.000Z',
  favorite: true,
  albums: [],
};
const data = new Blob(['bytes']);
let uploader: Awaited<ReturnType<typeof createImportUploader>>;
/** Sends one file and waits until it is on its way. */
async function send(file = item, onProgress = vi.fn()) {
  const before = new Set(tus.sending.keys());
  const result = uploader.send(file, data, onProgress);
  result.catch(() => {});
  await vi.waitFor(() => expect(tus.sending.size).toBe(before.size + 1));
  const id = [...tus.sending.keys()].find((key) => !before.has(key))!;
  return { id, result, onProgress, ...tus.sending.get(id)! };
}
afterEach(() => {
  uploader?.close();
  tus.sending.clear();
  tus.meta = [];
  tus.deleted = [];
});

describe('import uploader', () => {
  it('sends a file with its date and favorite, and gives its ID', async () => {
    uploader = await createImportUploader('1', 5);
    expect(tus.options).toMatchObject({
      limit: 5,
      allowedMetaFields: ['filename', 'filetype', 'captured', 'modified', 'favorite'],
    });
    const sent = await send();
    expect(sent.onProgress).toHaveBeenCalledWith(2);
    sent.success('42');
    await expect(sent.result).resolves.toBe('42');
    expect(tus.meta[0]).toMatchObject({
      filename: 'IMG_1.jpg',
      filetype: 'application/octet-stream',
      captured: '2019-05-04T10:00:00.000Z',
      modified: '2020-01-02T03:04:05.000Z',
      favorite: 'true',
    });
    expect(tus.deleted).toEqual([]);
  });

  it('sends empty details rather than none, which would arrive as "undefined"', async () => {
    uploader = await createImportUploader('1', 5);
    const sent = await send({
      ...item,
      captured: undefined,
      modified: undefined,
      favorite: false,
    });
    expect(tus.meta[0]).toMatchObject({ captured: '', modified: '', favorite: '' });
    sent.success(null);
    await expect(sent.result).resolves.toBeNull();
  });

  it('carries on a half-sent file only when everything about it is the same', async () => {
    const id = async (file: ImportItem, user = '1') => {
      uploader = await createImportUploader(user, 5);
      const sent = await send(file);
      sent.success('1');
      await sent.result;
      uploader.close();
      return sent.id;
    };
    const first = await id(item);
    expect(await id({ ...item, albums: ['Rome'] })).toBe(first);
    const others = [
      await id(item, '2'),
      await id({ ...item, key: 'elsewhere' }),
      await id({ ...item, size: 6 }),
      await id({ ...item, crc32: 8 }),
      await id({ ...item, captured: undefined }),
      await id({ ...item, modified: undefined }),
      await id({ ...item, favorite: false }),
    ];
    expect(new Set([first, ...others]).size).toBe(8);
  });

  it('can send a file again after it failed', async () => {
    uploader = await createImportUploader('1', 5);
    const failed = await send();
    failed.error(new Error('no answer'));
    await expect(failed.result).rejects.toThrow('no answer');
    const again = await send();
    again.success('43');
    await expect(again.result).resolves.toBe('43');
    expect(tus.deleted).toEqual([]);
  });

  it('refuses a file it is already sending, and still finishes the first', async () => {
    uploader = await createImportUploader('1', 5);
    const first = await send();
    await expect(uploader.send(item, data, vi.fn())).rejects.toThrow();
    first.success('44');
    await expect(first.result).resolves.toBe('44');
  });

  it('ignores news about a file it does not send, and progress without a number', async () => {
    uploader = await createImportUploader('1', 5);
    const sent = await send();
    tus.emit('upload-progress', undefined, { bytesUploaded: 9 });
    tus.emit('upload-progress', { id: 'other' }, { bytesUploaded: 9 });
    tus.emit('upload-success', undefined, {});
    tus.emit('upload-error', { id: 'other' }, new Error('not ours'));
    tus.emit('upload-progress', { id: sent.id }, { bytesUploaded: false });
    expect(sent.onProgress.mock.calls).toEqual([[2], [0]]);
    // An answer without its request says nothing about the new file.
    tus.emit('upload-success', { id: sent.id }, { status: 200 });
    await expect(sent.result).resolves.toBeNull();
  });

  it('says so when its queue takes no file, and can send it later', async () => {
    uploader = await createImportUploader('1', 5);
    tus.accept(false);
    await expect(uploader.send(item, data, vi.fn())).rejects.toThrow();
    tus.accept(true);
    const sent = await send();
    sent.success('43');
    await expect(sent.result).resolves.toBe('43');
  });

  it('gives up on what is left when closed', async () => {
    uploader = await createImportUploader('1', 5);
    const sent = await send();
    uploader.close();
    await expect(sent.result).rejects.toThrow('Import stopped');
    await expect(uploader.send(item, data, vi.fn())).rejects.toThrow('Import stopped');
  });
});

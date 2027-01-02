import { copyFile, unlink } from 'node:fs/promises';
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ERRORS, Server, Upload, type ServerOptions } from '@tus/server';
import { FileStore } from '@tus/file-store';
import { prisma } from '@/lib/db/prisma';
import { getAuthFromCookieHeader } from '@/lib/server/auth';
import { getInstanceSettings } from '@/lib/server/instance';
import { getTusStorageDir } from '@/lib/server/storagePaths';
import { getTusUploadPath, ensureTusUploadDir, memberTusUploads } from '@/lib/server/tusStorage';
import { parseServiceDate } from '@/lib/server/medias/captureDate';
import { createMediaFromPath } from '@/lib/server/medias/create';
import { checkUserQuotaSnapshot } from '@/lib/server/medias/quota';
import { assertStorageCapacity, storageFailure } from '@/lib/server/storageStatus';
import { demoBrowseOnly } from '@/lib/server/demo';
import { parseBigInt } from '@/lib/utils/parseBigInt';
type TusRequest = Parameters<NonNullable<ServerOptions['onUploadCreate']>>[0];
// FileStore's default writer replaces filesystem errors with a generic error.
// Preserve the actual cause so disk-full/permission failures remain actionable,
// retaining the received prefix for normal TUS HEAD/resume behavior.
class StorageAwareFileStore extends FileStore {
  // A saved upload is removed from here, so its library file answers for it: complete. "Not found"
  // would make a client that lost the last response send the whole file again. A deleted file does
  // not count, so it can be added again.
  async getUpload(id: string) {
    try {
      return await super.getUpload(id);
    } catch (error) {
      if (error !== ERRORS.FILE_NOT_FOUND && error !== ERRORS.FILE_NO_LONGER_EXISTS) throw error;
      const media = await prisma.media.findFirst({ where: { upload_id: id, deleted_at: null } });
      if (!media) throw error;
      const size = Number(media.size);
      return new Upload({
        id,
        size,
        offset: size,
        metadata: { pixb_owner: media.user_id.toString() },
      });
    }
  }
  async write(readable: Parameters<FileStore['write']>[0], id: string, offset: number) {
    let received = 0,
      checked = 0;
    const directory = await getTusStorageDir();
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length;
        if (checked === 0 || received - checked >= 1024 * 1024) {
          checked = received;
          assertStorageCapacity(directory, Math.max(chunk.length, 1024 * 1024)).then(
            () => callback(null, chunk),
            (error: Error) => callback(error),
          );
        } else callback(null, chunk);
      },
    });
    try {
      await pipeline(
        readable,
        counter,
        createWriteStream(await getTusUploadPath(id), { flags: 'r+', start: offset }),
      );
      return offset + received;
    } catch (error) {
      // Saved and removed meanwhile: a conflict makes the client ask again, and learn it is done.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw ERRORS.INVALID_OFFSET;
      throw storageFailure(error) || error;
    }
  }
}
let instance: Server | null = null;
async function owner(req: TusRequest) {
  req.signal?.throwIfAborted();
  const auth = await getAuthFromCookieHeader(req.headers.get('cookie'));
  req.signal?.throwIfAborted();
  if (!auth?.user || !auth.session) throw { status_code: 401, body: 'Unauthorized' };
  return auth.user;
}
type TusUpload = Parameters<NonNullable<ServerOptions['onUploadFinish']>>[1];
/** The library file an upload became, or null while it has none. */
export function uploadedFile(uploadId: string) {
  return prisma.media.findUnique({ where: { upload_id: uploadId } });
}
async function finalizeUpload(store: FileStore, req: TusRequest, upload: TusUpload) {
  const user = await owner(req);
  if (upload.metadata?.pixb_owner !== user.id.toString())
    throw { status_code: 404, body: 'Upload not found' };
  // The source has served once its file is saved. What can't be removed now is left to the
  // stale-upload cleanup.
  const saved = async (file: { id: bigint; live_photo_id: bigint | null }) => {
    await store.remove(upload.id).catch(() => {});
    return { headers: { 'X-Pixb-File': (file.live_photo_id ?? file.id).toString() } };
  };
  const existing = await uploadedFile(upload.id);
  if (existing) {
    if (existing.user_id !== user.id) throw { status_code: 404, body: 'Upload not found' };
    return saved(existing);
  }
  // Copied, not moved: if saving fails, the source is still there for the next attempt.
  const staging = await getTusUploadPath(`finalize-${crypto.randomUUID()}`);
  try {
    await assertStorageCapacity(await getTusStorageDir(), upload.size || 0);
    req.signal?.throwIfAborted();
    await copyFile(await getTusUploadPath(upload.id), staging);
    req.signal?.throwIfAborted();
    const result = await createMediaFromPath(
      user,
      staging,
      String(upload.metadata?.filename || 'upload'),
      String(upload.metadata?.filetype || 'application/octet-stream'),
      {
        isShared: false,
        collectionId: upload.metadata?.collection ? BigInt(upload.metadata.collection) : undefined,
        uploadId: upload.id,
        serviceDate: parseServiceDate(upload.metadata?.captured ?? ''),
        changedDate: parseServiceDate(upload.metadata?.modified ?? ''),
        isFavorite: upload.metadata?.favorite === 'true',
      },
    );
    if ('error' in result) throw { status_code: result.error.status, body: result.error.message };
    return await saved(result.data);
  } catch (error) {
    // A HEAD can finish the same upload while its last PATCH still does; one of them saved it.
    const winner = await uploadedFile(upload.id);
    if (winner?.user_id === user.id) return saved(winner);
    throw error;
  } finally {
    await unlink(staging).catch(() => {});
  }
}
/** What the member's unfinished uploads will take once they are saved. */
async function pendingBytes(userId: bigint): Promise<bigint> {
  const uploads = await memberTusUploads(userId.toString());
  if (!uploads.length) return 0n;
  // A saved upload can still be in the folder for a moment; the library already counts it.
  const files = await prisma.media.findMany({
    where: { upload_id: { in: uploads.map((upload) => upload.id) } },
    select: { upload_id: true },
    take: uploads.length,
  });
  const saved = new Set(files.map((file) => file.upload_id));
  return uploads.reduce(
    (total, upload) => (saved.has(upload.id) ? total : total + BigInt(upload.size)),
    0n,
  );
}
export async function getTusServer(): Promise<Server> {
  if (instance) return instance;
  await ensureTusUploadDir();
  const store = new StorageAwareFileStore({ directory: await getTusStorageDir() });
  instance = new Server({
    path: '/files',
    datastore: store,
    allowedCredentials: true,
    respectForwardedHeaders: true,
    onResponseError: async (_req, error) => {
      let failure = storageFailure(error);
      // FileStore metadata creation can conceal the original filesystem error.
      // Recheck capacity for this specific write error; never turn unrelated
      // server failures into a misleading disk-full response.
      if (!failure && 'body' in error && error.body === ERRORS.FILE_WRITE_ERROR.body) {
        try {
          await assertStorageCapacity(await getTusStorageDir());
        } catch (cause) {
          failure = storageFailure(cause);
        }
        if (!failure) return { status_code: 503, body: 'storageUnavailable' };
      }
      return failure ? { status_code: failure.status, body: failure.code } : undefined;
    },
    maxSize: async () => {
      const s = await getInstanceSettings();
      return s.maxUploadSize > 0 ? s.maxUploadSize * 1024 * 1024 : 0;
    },
    generateUrl: (_req, { proto, host, path, id }) => `${proto}://${host}${path}/${id}`,
    onIncomingRequest: async (req, id) => {
      if (req.method === 'OPTIONS') return;
      const user = await owner(req);
      if (req.method !== 'POST') {
        const upload = await store.getUpload(id);
        if (upload.metadata?.pixb_owner !== user.id.toString())
          throw { status_code: 404, body: 'Upload not found' };
        // A previous final-copy failure must not let HEAD report a completed
        // upload before its library entry exists. Retry finalization first.
        if (req.method === 'HEAD' && upload.size && upload.offset === upload.size)
          await finalizeUpload(store, req, upload);
      }
      if (req.method === 'PATCH') {
        const size = Number(req.headers.get('content-length') || 0);
        if (!Number.isSafeInteger(size) || size < 0)
          throw { status_code: 400, body: 'Invalid file size' };
        await assertStorageCapacity(await getTusStorageDir(), size);
      }
      req.signal?.throwIfAborted();
    },
    onUploadCreate: async (req, upload) => {
      const user = await owner(req),
        settings = await getInstanceSettings();
      if (demoBrowseOnly(user)) throw { status_code: 403, body: 'Uploads are off in the demo' };
      if (!upload.size || !Number.isSafeInteger(upload.size))
        throw { status_code: 422, body: 'Invalid file size' };
      if (settings.maxUploadSize > 0 && upload.size > settings.maxUploadSize * 1024 * 1024)
        throw { status_code: 413, body: 'File exceeds upload limit' };
      const name = String(upload.metadata?.filename || upload.metadata?.name || 'upload');
      // Without a storage limit there is nothing to add them up for.
      const pending = user.quota === 0 ? 0n : await pendingBytes(user.id);
      const issue = checkUserQuotaSnapshot(user, upload.size, pending);
      if (issue) throw { status_code: issue.status, body: issue.error.message };
      await assertStorageCapacity(await getTusStorageDir(), BigInt(upload.size) * 2n);
      // An import brings the dates and favorite its service had; empty means it had none.
      const { captured, modified, favorite } = upload.metadata ?? {};
      if (captured && !parseServiceDate(captured))
        throw { status_code: 422, body: 'Invalid capture date' };
      if (modified && !parseServiceDate(modified))
        throw { status_code: 422, body: 'Invalid modification date' };
      if (favorite && favorite !== 'true') throw { status_code: 422, body: 'Invalid favorite' };
      const collection = upload.metadata?.collection;
      if (collection) {
        const collectionId = /^\d+$/.test(collection) ? parseBigInt(collection) : null;
        if (
          collectionId === null ||
          !(await prisma.collection.findFirst({
            where: { id: collectionId, user_id: user.id },
          }))
        )
          throw { status_code: 404, body: 'Collection not found' };
      }
      req.signal?.throwIfAborted();
      return {
        metadata: {
          filename: name,
          filetype:
            upload.metadata?.filetype || upload.metadata?.type || 'application/octet-stream',
          pixb_owner: user.id.toString(),
          ...(collection ? { collection } : {}),
          ...(captured ? { captured } : {}),
          ...(modified ? { modified } : {}),
          ...(favorite ? { favorite } : {}),
        },
      };
    },
    onUploadFinish: (req, upload) => finalizeUpload(store, req, upload),
  });
  return instance;
}

import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteMediaFiles } from '@/lib/server/medias/storage';
import { getMediaDerivativePath } from '@/lib/server/storagePaths';

// On a real disk: removing a folder is what a fake file system gets wrong.
describe('folders left empty by a deleted file', () => {
  let root: string;
  let uploads: string;
  const exists = (target: string) =>
    access(target).then(
      () => true,
      () => false,
    );
  async function store(name: string) {
    const file = path.join(uploads, '4', 'media', name);
    for (const target of [file, getMediaDerivativePath(file, 'thumbnail')]) {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, 'x');
    }
    return file;
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'pixb-empty-folders-'));
    uploads = path.join(root, 'uploads');
    vi.stubEnv('STORAGE_PATH', root);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  it("removes a person's folders with their last file, and nothing above them", async () => {
    await deleteMediaFiles(await store('only.jpg'));
    expect(await exists(path.join(uploads, '4'))).toBe(false);
    expect(await exists(uploads)).toBe(true);
  });

  it('keeps the folders while another file is in them', async () => {
    const kept = await store('kept.jpg');
    const gone = await store('gone.jpg');
    await deleteMediaFiles(gone);
    expect(await exists(gone)).toBe(false);
    expect(await exists(kept)).toBe(true);
    expect(await exists(getMediaDerivativePath(kept, 'thumbnail'))).toBe(true);
  });

  it("keeps a person's folder that still holds their profile picture", async () => {
    const picture = path.join(uploads, '4', 'profile_picture', 'me.webp');
    await mkdir(path.dirname(picture), { recursive: true });
    await writeFile(picture, 'x');
    await deleteMediaFiles(await store('only.jpg'));
    expect(await exists(path.join(uploads, '4', 'media'))).toBe(false);
    expect(await exists(picture)).toBe(true);
  });
});

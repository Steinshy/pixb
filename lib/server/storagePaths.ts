import path from 'path';

function getStorageRoot(): string {
  const configured = process.env.STORAGE_PATH?.trim();
  if (!configured) return path.join(process.cwd(), 'storage');
  return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
}

export async function getMediaStorageDir(): Promise<string> {
  return path.join(getStorageRoot(), 'uploads');
}

export async function getTusStorageDir(): Promise<string> {
  return path.join(getStorageRoot(), 'tus-uploads');
}

/**
 * Generated files kept next to each original, never in place of it. Images are rebuilt on demand
 * when missing; a missing playable video copy means the original is played instead.
 */
export const MEDIA_DERIVATIVE_DIRS = {
  thumbnail: 'thumbnails',
  cover: 'covers',
  preview: 'previews',
  playback: 'playback',
} as const;

export type MediaDerivative = keyof typeof MEDIA_DERIVATIVE_DIRS;

export function getMediaDerivativePath(filePath: string, kind: MediaDerivative): string {
  const parsed = path.parse(filePath);
  const extension = kind === 'playback' ? '.mp4' : '.webp';
  return path.join(parsed.dir, MEDIA_DERIVATIVE_DIRS[kind], `${parsed.name}${extension}`);
}

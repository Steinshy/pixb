export const IMAGE_TYPES: string[] = [
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
];

/** Images most browsers can't display: the viewer shows a WebP preview made from them instead. */
const BROWSER_PREVIEW_TYPES = new Set(['image/heic', 'image/heif', 'image/tiff']);

export function needsBrowserPreview(mimeType: string): boolean {
  return BROWSER_PREVIEW_TYPES.has(mimeType);
}

/** Sharp can't decode these or read their EXIF block, as it does for other images. */
export function isHeif(mimeType: string): boolean {
  return mimeType === 'image/heic' || mimeType === 'image/heif';
}

/** Browsers show these, but Sharp can't read them. */
export function isBmp(mimeType: string): boolean {
  return mimeType === 'image/bmp' || mimeType === 'image/x-ms-bmp';
}

export const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'text/plain': '.txt',
  'application/pdf': '.pdf',
  'application/json': '.json',
  'application/zip': '.zip',
  'application/x-7z-compressed': '.7z',
  'application/x-rar-compressed': '.rar',
  'application/x-tar': '.tar',
  'application/gzip': '.gz',
  'application/x-gzip': '.gz',
  'application/x-bzip2': '.bz2',
  'application/x-xz': '.xz',
  'application/x-gameboy-rom': '.gb',
  'application/x-gameboy-color-rom': '.gbc',
  'application/x-gba-rom': '.gba',
  'application/x-nes-rom': '.nes',
  'application/x-snes-rom': '.sfc',
  'application/x-n64-rom': '.n64',
  'application/x-genesis-rom': '.md',
  'application/x-master-system-rom': '.sms',
  'application/x-game-gear-rom': '.gg',
  'application/x-nintendo-ds-rom': '.nds',
  'application/x-nintendo-3ds-rom': '.3ds',
};

const EXTENSION_MIME_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(MIME_EXTENSION_MAP)
    .filter(([mime]) => mime !== 'image/jpg' && mime !== 'audio/webm')
    .map(([mime, ext]) => [ext, mime]),
);

// Browsers often send no type for these (Windows knows few video formats), so the extension decides.
// Not .ts: it is TypeScript as often as an MPEG transport stream.
Object.assign(EXTENSION_MIME_MAP, {
  // Also a Mega Drive game's extension; the upload check tells them apart by their content.
  '.md': 'text/markdown',
  '.hif': 'image/heif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.mkv': 'video/x-matroska',
  '.m4v': 'video/mp4',
  '.avi': 'video/x-msvideo',
  '.mts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.3gp': 'video/3gpp',
  '.wmv': 'video/x-ms-wmv',
  '.flv': 'video/x-flv',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.cb7': 'application/x-7z-compressed',
  '.cbr': 'application/x-rar-compressed',
  '.cbz': 'application/zip',
  '.gb': 'application/x-gameboy-rom',
  '.gbc': 'application/x-gameboy-color-rom',
  '.gba': 'application/x-gba-rom',
  '.nes': 'application/x-nes-rom',
  '.sfc': 'application/x-snes-rom',
  '.smc': 'application/x-snes-rom',
  '.n64': 'application/x-n64-rom',
  '.v64': 'application/x-n64-rom',
  '.z64': 'application/x-n64-rom',
  '.gen': 'application/x-genesis-rom',
  '.smd': 'application/x-genesis-rom',
  '.sms': 'application/x-master-system-rom',
  '.gg': 'application/x-game-gear-rom',
  '.nds': 'application/x-nintendo-ds-rom',
  '.3ds': 'application/x-nintendo-3ds-rom',
  '.cia': 'application/x-nintendo-3ds-rom',
});

export function guessMimeType(filename: string): string | null {
  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot).toLowerCase() : '';
  return EXTENSION_MIME_MAP[ext] || null;
}

export function resolveUploadMimeType(filename: string, declaredMimeType?: string | null): string {
  const declared = declaredMimeType?.trim();
  if (declared && declared !== 'application/octet-stream') return declared;
  return guessMimeType(filename) || declared || 'application/octet-stream';
}

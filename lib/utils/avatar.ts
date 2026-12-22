export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Formats the browser cropper and Sharp can both decode; HEIC is excluded on purpose. */
export const AVATAR_MIME_EXTENSION_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export const AVATAR_IMAGE_TYPES: string[] = Object.keys(AVATAR_MIME_EXTENSION_MAP);

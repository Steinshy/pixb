// Characters and names Windows refuses; one of them can make a whole archive fail to open there.
// eslint-disable-next-line no-control-regex -- control characters are exactly what must go
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

export function safeFileName(name: string): string {
  const safe = name.replace(FORBIDDEN, '_').replace(/[. ]+$/, '');
  return !safe || RESERVED.test(safe) ? `_${safe}` : safe;
}

export function disposition(type: 'inline' | 'attachment', filename: string): string {
  return `${type}; filename*=UTF-8''${encodeURIComponent(filename.replace(/[\r\n]/g, ''))}`;
}
export const attachmentHeader = (filename: string) => disposition('attachment', filename);

function splitName(name: string): [stem: string, extension: string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
}
export const nameWithoutExtension = (name: string) => splitName(name)[0];
/** The clip of a Live Photo is named after its photo, so the two are found side by side. */
export const clipName = (photo: string, clip: string) =>
  nameWithoutExtension(photo) + splitName(clip)[1];

/** Gives every file its own name: a second "photo.jpg" becomes "photo (2).jpg". */
export function uniqueNames(): (name: string) => string {
  const used = new Set<string>();
  const next = new Map<string, number>();
  // Case is ignored, as Windows and macOS do.
  return (name) => {
    const safe = safeFileName(name);
    const key = safe.toLowerCase();
    const [stem, extension] = splitName(safe);
    let candidate = safe;
    let number = next.get(key) ?? 2;
    while (used.has(candidate.toLowerCase())) candidate = `${stem} (${number++})${extension}`;
    next.set(key, number);
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

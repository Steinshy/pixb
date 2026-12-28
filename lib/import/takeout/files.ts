import type { ZipItem } from '../zip';

const JSON_MAX_BYTES = 1024 * 1024;
const FILES_AT_ONCE = 32;

export const parent = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0));
export const isJson = (path: string) => /\.json$/i.test(path);
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export type Json = Record<string, unknown>;
export const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;

/** Null for a .json file that makes no sense. */
export async function readJson(item: ZipItem): Promise<Json | null> {
  if (item.size > JSON_MAX_BYTES) return null;
  const content = await (await item.open()).text();
  try {
    return record(JSON.parse(content));
  } catch {
    return null;
  }
}

/** Reads small files, a few at a time, and hands over what was found in each. */
export async function readEach<T>(
  items: ZipItem[],
  read: (item: ZipItem) => Promise<T>,
  found: (item: ZipItem, content: T) => void,
  onProgress: (done: number) => void = () => {},
) {
  for (let start = 0; start < items.length; start += FILES_AT_ONCE) {
    const batch = items.slice(start, start + FILES_AT_ONCE);
    const contents = await Promise.all(batch.map(read));
    batch.forEach((item, index) => found(item, contents[index]));
    onProgress(Math.min(start + FILES_AT_ONCE, items.length));
  }
}

/** Google cuts long names and replaces some characters; the title still has the real one. */
export function originalName(name: string, title: string): string {
  const extension = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? '';
  return title.toLowerCase().endsWith(extension) && !/[/\\]/.test(title) ? title : name;
}

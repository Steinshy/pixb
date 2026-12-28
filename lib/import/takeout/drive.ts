import { plausibleDate } from '@/lib/utils/plausibleDate';
import type { ImportItem } from '../types';
import type { ZipItem } from '../zip';
import { basename, isJson, originalName, parent, readJsons, text, type Json } from './files';
import { SidecarNames } from './names';

// The export's own page lists every product with the name of its folder, which can be translated.
const INDEX = 'Takeout/archive_browser.html';
const INDEX_MAX_BYTES = 32 * 1024 * 1024;
const FOLDER = /data-english-name="DRIVE"\s+data-folder-name="([^"]+)"/;
// `plan.pdf-info(1).json`, with a word in the account's language that can be cut short.
const SUFFIX = /-[\p{L}\p{M}]*(\(\d+\))?\.json$/iu;
const GOOGLE = 'application/vnd.google-apps.';

/** Where Drive's files are, as the start of their paths. */
export async function driveFolders(items: ZipItem[]): Promise<string[]> {
  const folders = new Set(['Takeout/Drive/']);
  for (const item of items) {
    if (item.path !== INDEX || item.size > INDEX_MAX_BYTES) continue;
    const page = await item.open().then(
      (content) => content.text(),
      () => '',
    );
    const name = FOLDER.exec(page)?.[1];
    if (name) folders.add(`Takeout/${name}/`);
  }
  return [...folders];
}

type About = { title: string; modified?: string; converted: boolean };

/** What Google says of a file or folder, when the export was asked for more information. */
function aboutFile(json: Json | null): About | null {
  const [title, type, changed] = [json?.title, json?.mime_type, json?.content_last_modified].map(
    text,
  );
  if (!title || !type || !changed) return null;
  return {
    title,
    modified: plausibleDate(Date.parse(changed))?.toISOString(),
    // A document of Google's own, which came out as another kind of file: "Plan" as "Plan.docx".
    converted: type.startsWith(GOOGLE) && type !== `${GOOGLE}folder`,
  };
}

/** The files of Drive, with when they last changed. What Google adds about them isn't one. */
export async function readDrive(
  items: ZipItem[],
  onProgress: (done: number) => void,
): Promise<ImportItem[]> {
  const files = items.filter(({ path }) => !isJson(path));
  const details = new Map<string, [string, About][]>();
  await readJsons(
    items.filter(({ path }) => isJson(path)),
    (item, json) => {
      const about = aboutFile(json);
      if (!about) return void files.push(item);
      const [folder, name] = [parent(item.path), basename(item.path)];
      const known = details.get(folder) ?? [];
      // A long name is cut before the word is, so the whole one counts too, and more.
      known.push([name.replace(SUFFIX, '$1.json'), about], [name, about]);
      details.set(folder, known);
    },
    onProgress,
  );
  const folders = new Map([...details].map(([path, found]) => [path, new SidecarNames(found, [])]));
  return files.map(({ path, size, crc32, open, modified }) => {
    const name = basename(path);
    const names = folders.get(parent(path));
    const document = names?.own(name.replace(/\.[^.]+$/, ''));
    const about = names?.own(name) ?? (document?.converted ? document : undefined);
    return {
      key: path,
      name: about ? originalName(name, about.title) : name,
      size,
      crc32,
      open,
      modified: about?.modified ?? modified,
      favorite: false,
      albums: [],
      inDrive: true,
    };
  });
}

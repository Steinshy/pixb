import { plausibleDate } from '@/lib/utils/plausibleDate';
import type { ImportItem } from '../types';
import type { ZipItem } from '../zip';
import {
  basename,
  isJson,
  originalName,
  parent,
  readEach,
  readJson,
  text,
  type Json,
} from './files';
import { SidecarNames } from './names';

// The export's own page lists every product with the name of its folder, which can be translated.
const INDEX = 'Takeout/archive_browser.html';
const INDEX_MAX_BYTES = 32 * 1024 * 1024;
const FOLDER = /data-english-name="DRIVE"\s+data-folder-name="([^"]+)"/;
// `plan.pdf-info(1).json`, with a word in the account's language that can be cut short.
const SUFFIX = /-[\p{L}\p{M}]*(\(\d+\))?\.json$/iu;
const GOOGLE = 'application/vnd.google-apps.';
// masontail: Google translates this folder and nothing in the export says which one it is, so only
// the languages of PixB are known. In others the trash comes in; add its name here.
const TRASH = /^(Trash|Bin|Corbeille|Papierkorb|Papelera|Cestino|Prullenbak|Lixeira)\//;
// A shortcut comes out as a small page with a link to the file it stands for.
const SHORTCUT =
  /^<!DOCTYPE NETSCAPE-Bookmark-file-1>.*<TITLE>Shortcut<\/TITLE>.*https:\/\/drive\.google\.com\//s;
const SHORTCUT_MAX_BYTES = 16 * 1024;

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

/** Whether a file is in Drive's trash, which is a folder among the others. */
export const inDriveTrash = (path: string, folders: string[]) =>
  folders.some((folder) => path.startsWith(folder) && TRASH.test(path.slice(folder.length)));

const isShortcut = (item: ZipItem) =>
  item.open().then(
    async (content) => SHORTCUT.test(await content.text()),
    // One that can't be read is reported like any other file, when its turn comes.
    () => false,
  );

/** The files of Drive, with when they last changed, without shortcuts and what Google adds. */
export async function readDrive(
  items: ZipItem[],
  onProgress: (done: number) => void,
): Promise<ImportItem[]> {
  const mayBeShortcut = ({ path, size }: ZipItem) =>
    /\.html$/i.test(path) && size <= SHORTCUT_MAX_BYTES;
  const files = items.filter((item) => !isJson(item.path) && !mayBeShortcut(item));
  await readEach(items.filter(mayBeShortcut), isShortcut, (item, shortcut) => {
    if (!shortcut) files.push(item);
  });
  const details = new Map<string, [string, About][]>();
  await readEach(
    items.filter(({ path }) => isJson(path)),
    readJson,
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

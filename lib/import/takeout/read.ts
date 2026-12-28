import { COLLECTION_DESCRIPTION_MAX_LENGTH } from '@/lib/config/library';
import { collectionName } from '@/lib/import/collectionName';
import { cutText } from '@/lib/utils/cutText';
import { fileHash } from '@/lib/utils/fileHash';
import { guessMimeType } from '@/lib/utils/mimeTypes';
import { plausibleDate } from '@/lib/utils/plausibleDate';
import type { ImportAlbum, ImportItem } from '../types';
import { listZip, type ZipItem } from '../zip';
import { driveFolders, inDriveTrash, readDrive } from './drive';
import {
  basename,
  isJson,
  originalName,
  parent,
  readEach,
  readJson,
  record,
  text,
  type Json,
} from './files';
import { SidecarNames } from './names';

type Details = {
  title: string;
  captured?: string;
  favorite: boolean;
  trashed: boolean;
  used?: boolean;
};
type Folder = {
  sidecars: [string, Details][];
  files: { name: string; item: ZipItem }[];
  album?: { name: string; description?: string };
};

export type TakeoutPlan = {
  items: ImportItem[];
  albums: ImportAlbum[];
  /** Imported with the date in the file, because Google gave no details for them. */
  withoutDetails: number;
  /** Left out: in Google's trash. */
  trashed: number;
  /** From Google Drive, without the files that are in Google Photos too. */
  drive: { media: ImportItem[]; other: ImportItem[] };
  /** Left out: photos and videos of other Google products, such as Contacts. */
  outside: number;
  /** Details whose photo is in none of the ZIPs; more than a few mean that one is missing. */
  missing: number;
};

const JUNK = /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|archive_browser\.html$)/i;

const isPhotoOrVideo = (name: string) => /^(image|video)\//.test(guessMimeType(name) ?? '');
/** The same for two files with the same contents, almost certainly. */
const contentKey = ({ size, crc32 }: { size: number; crc32: number }) => `${size}:${crc32}`;

function photoDetails(json: Json): Details | null {
  const taken = json.photoTakenTime as { timestamp?: unknown } | undefined;
  if (!taken || typeof taken !== 'object') return null;
  return {
    title: text(json.title),
    captured: plausibleDate(Number(taken.timestamp ?? NaN) * 1000)?.toISOString(),
    favorite: json.favorited === true,
    trashed: json.trashed === true,
  };
}

/** The same photo in two folders, told by its details; null when they say too little. */
const photoKey = ({ title, captured }: Details) =>
  title && captured ? `${title}\0${captured}` : null;

/** Folders by path, over every ZIP: a photo and its details can be in different ones. */
async function readFolders(items: ZipItem[], onProgress: (done: number) => void) {
  const folders = new Map<string, Folder>();
  const folder = (path: string) => {
    let found = folders.get(path);
    if (!found) folders.set(path, (found = { sidecars: [], files: [] }));
    return found;
  };
  const jsons: ZipItem[] = [];
  for (const item of items)
    if (isJson(item.path)) jsons.push(item);
    else folder(parent(item.path)).files.push({ name: basename(item.path), item });
  await readEach(
    jsons,
    readJson,
    ({ path }, json) => {
      const details = json && photoDetails(json);
      // An album is told by its content: the name of this file is translated. Older exports wrap it.
      const about = record(json?.albumData) ?? json;
      if (details) folder(parent(path)).sidecars.push([basename(path), details]);
      else if (about && 'title' in about && ('date' in about || 'access' in about))
        folder(parent(path)).album = {
          name: collectionName(text(about.title)) || collectionName(basename(parent(path))),
          description:
            cutText(text(about.description), COLLECTION_DESCRIPTION_MAX_LENGTH) || undefined,
        };
    },
    onProgress,
  );
  return folders;
}

/** Joins the copies of one file: same name, or else the same contents. The first one stays. */
async function withoutCopies(found: ImportItem[]): Promise<ImportItem[]> {
  const similar = new Map<string, ImportItem[]>();
  for (const item of found) {
    const key = contentKey(item);
    similar.set(key, [...(similar.get(key) ?? []), item]);
  }
  const join = (group: Map<string, ImportItem>, key: string, item: ImportItem) => {
    const first = group.get(key);
    if (!first) return void group.set(key, item);
    first.captured ??= item.captured;
    first.favorite ||= item.favorite;
    first.inDrive ||= item.inDrive;
    first.modified ??= item.modified;
    first.albums = [...new Set([...first.albums, ...item.albums])];
  };
  const kept: ImportItem[] = [];
  for (const items of similar.values()) {
    const byName = new Map<string, ImportItem>();
    for (const item of items) join(byName, item.name.toLowerCase(), item);
    if (byName.size === 1) {
      kept.push(...byName.values());
      continue;
    }
    const byContent = new Map<string, ImportItem>();
    for (const item of byName.values()) join(byContent, (await fileHash(await item.open()))!, item);
    kept.push(...byContent.values());
  }
  return kept;
}

/**
 * Reads the ZIP files of one Google Takeout export: which photos to add, with their dates,
 * favorites and albums, and which files of Drive. They stay in the ZIPs until they are opened.
 */
export async function readTakeout(
  zips: File[],
  onProgress: (done: number, total: number) => void = () => {},
): Promise<TakeoutPlan> {
  const all: ZipItem[] = [];
  for (const zip of zips) for (const item of await listZip(zip)) all.push(item);
  // Kept away from the reader of Google Photos: an older export someone keeps in Drive isn't part of
  // this one.
  const drives = await driveFolders(all);
  const [items, driveItems]: [ZipItem[], ZipItem[]] = [[], []];
  for (const item of all)
    if (!JUNK.test(item.path))
      (drives.some((folder) => item.path.startsWith(folder)) ? driveItems : items).push(item);
  const count = (list: ZipItem[]) => list.filter(({ path }) => isJson(path)).length;
  const [first, total] = [count(driveItems), count(driveItems) + count(items)];
  const driveFiles = await readDrive(driveItems, (done) => onProgress(done, total));
  const inDrive = driveFiles.filter(({ key }) => !inDriveTrash(key, drives));
  const folders = await readFolders(items, (done) => onProgress(first + done, total));
  // Google Photos is where photos have details; its folder's own name is translated.
  const products = new Set<string>();
  for (const [path, { sidecars }] of folders) if (sidecars.length) products.add(parent(path));

  let trashed = driveFiles.length - inDrive.length;
  let missing = 0;
  const outside = new Set<string>();
  const found: ImportItem[] = [];
  const withoutDetails = new Set<ImportItem>();
  const byPhoto = new Map<string, ImportItem[]>();
  const descriptions = new Map<string, string | undefined>();
  // Folders by year come first: their details win over those of an album's copy.
  const ordered = [...folders].sort(([, a], [, b]) => Number(!!a.album) - Number(!!b.album));
  for (const [path, { sidecars, files, album }] of ordered) {
    if (!products.has(parent(path))) {
      for (const { name, item } of files) if (isPhotoOrVideo(name)) outside.add(contentKey(item));
      continue;
    }
    const names = new SidecarNames(
      sidecars,
      files.map((file) => file.name),
    );
    if (album && !descriptions.get(album.name)) descriptions.set(album.name, album.description);
    for (const { name, item } of files) {
      const own = names.own(name);
      if (own) own.used = true;
      const details = own ?? names.borrowed(name);
      if (details?.trashed) {
        trashed++;
        continue;
      }
      const photo: ImportItem = {
        key: item.path,
        name: own ? originalName(name, own.title) : name,
        size: item.size,
        crc32: item.crc32,
        open: item.open,
        captured: details?.captured,
        favorite: details?.favorite ?? false,
        albums: album ? [album.name] : [],
      };
      found.push(photo);
      if (!details) withoutDetails.add(photo);
      const known = details && photoKey(details);
      if (known) byPhoto.set(known, [...(byPhoto.get(known) ?? []), photo]);
    }
  }
  // An album can hold only the details of a photo, which is itself in its year's folder.
  for (const { sidecars, album } of folders.values())
    for (const [, details] of sidecars) {
      if (details.used || details.trashed) continue;
      const known = album && photoKey(details);
      const photos = known && byPhoto.get(known);
      if (!photos) missing++;
      else for (const photo of photos) photo.albums = [...new Set([...photo.albums, album.name])];
    }
  // One that is in Google Photos too isn't left out.
  for (const item of found) outside.delete(contentKey(item));
  const everything = await withoutCopies([...found, ...inDrive]);
  const onlyInDrive = new Set(inDrive);
  const kept = everything.filter((item) => !onlyInDrive.has(item));
  const drive = everything.filter((item) => onlyInDrive.has(item));
  // The most recent first, as the library shows them: the others then arrive below what someone is
  // looking at instead of pushing it away.
  const newestFirst = (date: (item: ImportItem) => string | undefined) => {
    const time = (item: ImportItem) => Date.parse(date(item) ?? '') || Infinity;
    return (a: ImportItem, b: ImportItem) => (time(a) === time(b) ? 0 : time(b) - time(a));
  };
  kept.sort(newestFirst(({ captured }) => captured));
  drive.sort(newestFirst(({ modified }) => modified));
  const counts = new Map<string, number>();
  for (const item of kept)
    for (const name of item.albums) counts.set(name, (counts.get(name) ?? 0) + 1);
  return {
    items: kept,
    albums: [...counts].map(([name, count]) => ({
      name,
      description: descriptions.get(name),
      count,
    })),
    withoutDetails: kept.filter((item) => withoutDetails.has(item)).length,
    trashed,
    drive: {
      media: drive.filter(({ name }) => isPhotoOrVideo(name)),
      other: drive.filter(({ name }) => !isPhotoOrVideo(name)),
    },
    outside: outside.size,
    missing,
  };
}

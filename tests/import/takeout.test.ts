import { describe, expect, it } from 'vitest';
import { SidecarNames } from '@/lib/import/takeout/names';
import { chosenItems } from '@/lib/import/takeout/driveChoice';
import { readTakeout } from '@/lib/import/takeout/read';
import { makeZip } from './zips';

const TAKEN = Date.UTC(2023, 6, 14, 10, 0, 0) / 1000;
const details = (title: string, more: object = {}) => ({
  title,
  photoTakenTime: { timestamp: String(TAKEN), formatted: '14 juil. 2023' },
  ...more,
});
const album = (title: string, description = '') => ({ title, description, access: 'protected' });
const YEAR = 'Takeout/Google Photos/Photos from 2023';
const ROME = 'Takeout/Google Photos/Rome';

// 47 characters and an extension: what Google leaves of a longer name.
const CUT = 'Screenshot_20230714-100000_Some long application';
const cutPhoto = `${CUT.slice(0, 47)}.jpg`;

describe('matching a photo with its details', () => {
  const match = (json: string, name: string, others: string[] = []) => {
    const names = new SidecarNames([[json, 'found']], [name, ...others]);
    return [names.own(name), names.borrowed(name)];
  };

  it.each([
    ['older exports', 'IMG_1.jpg.json', 'IMG_1.jpg'],
    ['newer exports', 'IMG_1.HEIC.supplemental-metadata.json', 'IMG_1.HEIC'],
    ['a suffix cut short', 'IMG_1.jpg.supplemental-me.json', 'IMG_1.jpg'],
    ['a suffix cut to a letter', 'IMG_1.jpg.s.json', 'IMG_1.jpg'],
    ['a suffix cut to its dot', 'IMG_1.jpg..json', 'IMG_1.jpg'],
    ['a number moved after the name', 'IMG_1.jpg(2).json', 'IMG_1(2).jpg'],
    ['a number after the suffix', 'IMG_1.jpg.supplemental-metadata(2).json', 'IMG_1(2).jpg'],
    ['a number that stayed', 'IMG_1(2).jpg.json', 'IMG_1(2).jpg'],
    ['a long name cut', `${cutPhoto.slice(0, 46)}.json`, cutPhoto],
    [
      'a long name cut and numbered',
      `${cutPhoto.slice(0, 46)}(1).json`,
      cutPhoto.replace('.jpg', '(1).jpg'),
    ],
    ['another case', 'img_1.JPG.json', 'IMG_1.jpg'],
    ['accents written in two ways', 'e\u0301te\u0301.jpg.json', '\u00e9t\u00e9.jpg'],
    ['no extension', 'photo.supplemental-metadata.json', 'photo'],
  ])('%s', (_case, json, name) => expect(match(json, name)[0]).toBe('found'));

  it.each([
    ['another number', 'IMG_1.jpg(2).json', 'IMG_1(3).jpg'],
    ['a numbered photo and the plain details', 'IMG_1.jpg.json', 'IMG_1(2).jpg'],
    ['a longer name', 'IMG_1.jpg.json', 'IMG_10.jpg'],
    ['a clip without its photo', 'IMG_1.HEIC.json', 'IMG_1.MP4'],
    ['a dash that is no edit', 'IMG.jpg.json', 'IMG-beach.jpg'],
    ['two long names that begin alike', `${'a'.repeat(40)}.json`, `${'a'.repeat(60)}.jpg`],
  ])('does not mix up %s', (_case, json, name) =>
    expect(match(json, name)).toEqual([undefined, undefined]),
  );

  it.each([
    ['English', 'IMG_1-edited.jpg'],
    ['French', 'IMG_1-modifié.jpg'],
    ['German', 'IMG_1-bearbeitet.jpg'],
    ['Spanish, cut short', 'IMG_1-ha edi.jpg'],
  ])('an edited copy borrows the details of its photo (%s)', (_case, name) =>
    expect(match('IMG_1.jpg.json', name)).toEqual([undefined, 'found']),
  );

  it('an edited copy keeps its number, and can be of another type', () => {
    expect(match('IMG_1.jpg(2).json', 'IMG_1-edited(2).jpg')[1]).toBe('found');
    expect(match('IMG_1.HEIC.json', 'IMG_1-edited.jpg', ['IMG_1.HEIC'])[1]).toBe('found');
  });

  it.each([
    ['IMG_1.HEIC', 'IMG_1.MP4'],
    ['MVIMG_1.jpg', 'MVIMG_1.MP4'],
    ['IMG_1(2).HEIC', 'IMG_1(2).MOV'],
    ['PXL_1.MP.jpg', 'PXL_1.MP'],
  ])('the clip of %s borrows its details', (photo, clip) =>
    expect(match(`${photo}.json`, clip, [photo])).toEqual([undefined, 'found']),
  );

  it('prefers an exact name to one that only fits', () => {
    const names = new SidecarNames(
      [
        ['IMG_1.jpg(2).json', 'moved'],
        ['IMG_1(2).jpg.json', 'exact'],
      ],
      [],
    );
    expect(names.own('IMG_1(2).jpg')).toBe('exact');
  });
});

describe('reading a Takeout export', () => {
  it('finds dates, favorites, albums and full names over several ZIPs', async () => {
    const longTitle = `${CUT} with the rest of its name.jpg`;
    const plan = await readTakeout([
      await makeZip({
        [`${YEAR}/IMG_1.jpg`]: 'one',
        [`${YEAR}/${cutPhoto}`]: 'screenshot',
        [`${ROME}/métadonnées.json`]: album('Rome, été', 'Nos vacances'),
      }),
      await makeZip(
        {
          [`${YEAR}/IMG_1.jpg.supplemental-metadata.json`]: details('IMG_1.jpg', {
            favorited: true,
          }),
          [`${YEAR}/${cutPhoto.slice(0, 46)}.json`]: details(longTitle),
          [`${ROME}/IMG_1.jpg`]: 'one',
          [`${ROME}/IMG_1.jpg.supplemental-metadata.json`]: details('IMG_1.jpg'),
        },
        { level: 6 },
      ),
    ]);
    const { items, ...rest } = plan;
    expect(items).toMatchObject([
      {
        key: `${YEAR}/IMG_1.jpg`,
        name: 'IMG_1.jpg',
        size: 3,
        favorite: true,
        albums: ['Rome, été'],
        captured: '2023-07-14T10:00:00.000Z',
      },
      { name: longTitle, favorite: false, albums: [] },
    ]);
    expect(await (await items[0].open()).text()).toBe('one');
    expect(rest).toEqual({
      albums: [{ name: 'Rome, été', description: 'Nos vacances', count: 1 }],
      withoutDetails: 0,
      drive: { media: [], other: [] },
      outside: 0,
      trashed: 0,
      missing: 0,
    });
  });

  it('keeps one photo in every album it was in', async () => {
    const copy = { 'IMG_1.jpg': 'one', 'IMG_1.jpg.json': details('IMG_1.jpg') };
    const folder = (name: string, files: object) =>
      Object.fromEntries(
        Object.entries(files).map(([file, content]) => [
          `Takeout/Google Fotos/${name}/${file}`,
          content,
        ]),
      );
    const { items, albums } = await readTakeout([
      await makeZip({
        ...folder('Rom', { ...copy, 'Metadaten.json': album('Rom') }),
        ...folder('Beste', { ...copy, 'Metadaten.json': album('Beste') }),
        ...folder('Fotos von 2023', copy),
      }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].albums).toEqual(['Rom', 'Beste']);
    expect(albums.map(({ name, count }) => [name, count])).toEqual([
      ['Rom', 1],
      ['Beste', 1],
    ]);
  });

  it('joins the same contents under two names, but never two photos that share a name', async () => {
    const { items } = await readTakeout([
      await makeZip({
        [`${YEAR}/IMG_1.jpg`]: 'same',
        [`${YEAR}/IMG_1.jpg.json`]: details('IMG_1.jpg'),
        [`${YEAR}/copy.jpg`]: 'same',
        [`${YEAR}/copy.jpg.json`]: details('copy.jpg', { favorited: true }),
        [`${YEAR}/IMG_1(1).jpg`]: 'else',
        [`${YEAR}/IMG_1.jpg(1).json`]: details('IMG_1.jpg'),
      }),
    ]);
    expect(items.map(({ name, favorite }) => [name, favorite])).toEqual([
      ['IMG_1.jpg', true],
      ['IMG_1.jpg', false],
    ]);
    expect(await Promise.all(items.map(async (item) => (await item.open()).text()))).toEqual([
      'same',
      'else',
    ]);
  });

  it('keeps edited copies and clips under their own names, with the date of the photo', async () => {
    const { items, withoutDetails } = await readTakeout([
      await makeZip({
        [`${YEAR}/IMG_1.HEIC`]: 'photo',
        [`${YEAR}/IMG_1.HEIC.json`]: details('IMG_1.HEIC', { favorited: true }),
        [`${YEAR}/IMG_1.MP4`]: 'clip',
        [`${YEAR}/IMG_1-edited.HEIC`]: 'edited photo',
      }),
    ]);
    expect(items.map(({ name, favorite, captured }) => [name, favorite, captured])).toEqual(
      ['IMG_1.HEIC', 'IMG_1.MP4', 'IMG_1-edited.HEIC'].map((name) => [
        name,
        true,
        '2023-07-14T10:00:00.000Z',
      ]),
    );
    expect(withoutDetails).toBe(0);
  });

  it('leaves out the trash, other products and system files, and says how many', async () => {
    const plan = await readTakeout([
      await makeZip({
        'Takeout/archive_browser.html': '<html>',
        'Takeout/Contacts/All/Ana.jpg': 'face',
        'Takeout/Contacts/All/info.json': { name: 'Ana' },
        [`${YEAR}/IMG_1.jpg`]: 'one',
        [`${YEAR}/IMG_1.jpg.json`]: details('IMG_1.jpg', { trashed: true }),
        [`${YEAR}/._IMG_2.jpg.json`]: 'not JSON',
        [`${YEAR}/.DS_Store`]: 'x',
        '__MACOSX/Takeout/x.jpg': 'x',
        [`${YEAR}/IMG_3.jpg`]: 'three',
      }),
    ]);
    expect(plan).toMatchObject({
      trashed: 1,
      outside: 1,
      missing: 0,
      withoutDetails: 1,
      albums: [],
    });
    expect(plan.items.map((item) => item.name)).toEqual(['IMG_3.jpg']);
    expect(plan.items[0].captured).toBeUndefined();
  });

  it('fills an album that holds only the details of a photo', async () => {
    const { items, albums, missing } = await readTakeout([
      await makeZip({
        [`${ROME}/metadata.json`]: { albumData: album('Rome', 'Spring') },
        [`${ROME}/IMG_1.jpg.json`]: details('IMG_1.jpg'),
        [`${ROME}/IMG_2.jpg.json`]: details('IMG_2.jpg'),
        [`${YEAR}/IMG_1.jpg`]: 'one',
        [`${YEAR}/IMG_1.jpg.json`]: details('IMG_1.jpg'),
        [`${YEAR}/IMG_1.mp4`]: 'its clip',
        [`${YEAR}/IMG_1(1).jpg`]: 'another day',
        [`${YEAR}/IMG_1.jpg(1).json`]: details('IMG_1.jpg', { photoTakenTime: { timestamp: '1' } }),
      }),
    ]);
    expect(items.map((item) => [item.size, item.albums])).toEqual([
      [3, ['Rome']],
      [8, ['Rome']],
      [11, []],
    ]);
    expect(albums).toEqual([{ name: 'Rome', description: 'Spring', count: 2 }]);
    expect(missing).toBe(1);
  });

  it('puts no photo in an album when the details say too little', async () => {
    const undated = { photoTakenTime: { timestamp: '0' } };
    const { items, missing } = await readTakeout([
      await makeZip({
        [`${ROME}/metadata.json`]: album('Rome'),
        [`${ROME}/image.jpg.json`]: details('image.jpg', undated),
        [`${ROME}/untitled.jpg.json`]: details(''),
        [`${YEAR}/image.jpg`]: 'another image',
        [`${YEAR}/image.jpg.json`]: details('image.jpg', undated),
        [`${YEAR}/unnamed.jpg`]: 'another one',
        [`${YEAR}/unnamed.jpg.json`]: details(''),
      }),
    ]);
    expect(items.map((item) => item.albums)).toEqual([[], []]);
    expect(missing).toBe(2);
  });

  it('never cuts an emoji of an album in half', async () => {
    const { albums } = await readTakeout([
      await makeZip({
        [`${ROME}/metadata.json`]: album(`${'a'.repeat(99)}🌊`, `${'b'.repeat(499)}🌊`),
        [`${ROME}/IMG_1.jpg`]: 'one',
        [`${ROME}/IMG_1.jpg.json`]: details('IMG_1.jpg'),
      }),
    ]);
    expect(albums).toEqual([{ name: 'a'.repeat(99), description: 'b'.repeat(499), count: 1 }]);
  });

  it('counts details whose photo is in none of the ZIPs', async () => {
    const { items, missing } = await readTakeout([
      await makeZip({
        [`${YEAR}/IMG_1.jpg`]: 'one',
        [`${YEAR}/IMG_1.jpg.json`]: details('IMG_1.jpg'),
        [`${YEAR}/IMG_2.jpg.json`]: details('IMG_2.jpg'),
      }),
    ]);
    expect([items.length, missing]).toEqual([1, 1]);
  });

  it('drops dates PixB would refuse, instead of losing the photo', async () => {
    const taken = [undefined, '0', 'soon', '-99999999999', '99999999999'];
    const files = Object.fromEntries(
      taken.flatMap((timestamp, i) => [
        [`${YEAR}/${i}.jpg`, `photo ${i}`],
        [`${YEAR}/${i}.jpg.json`, { title: `${i}.jpg`, photoTakenTime: { timestamp } }],
      ]),
    );
    const { items } = await readTakeout([await makeZip(files)]);
    expect(items).toHaveLength(taken.length);
    expect(items.every((item) => item.captured === undefined)).toBe(true);
  });

  it('survives details that make no sense', async () => {
    const { items, albums } = await readTakeout([
      await makeZip({
        [`${YEAR}/a.jpg`]: 'a',
        [`${YEAR}/a.jpg.json`]: details('a.jpg'),
        [`${YEAR}/b.jpg`]: 'b',
        [`${YEAR}/b.jpg.json`]: '{ broken',
        [`${YEAR}/c.jpg`]: 'c',
        [`${YEAR}/c.jpg.json`]: { title: 7, photoTakenTime: 'yesterday' },
        [`${YEAR}/d.jpg`]: 'd',
        [`${YEAR}/d.jpg.json`]: details('../d.jpg'),
        [`${YEAR}/e.jpg`]: 'e',
        [`${YEAR}/e.jpg.json`]: ' '.repeat(1024 * 1024 + 1),
        [`${YEAR}/list.json`]: '[1]',
        [`${ROME}/a.jpg`]: 'a',
        [`${ROME}/metadata.json`]: album('', 'x'.repeat(600)),
      }),
    ]);
    expect(items.map((item) => item.name)).toEqual(['b.jpg', 'c.jpg', 'e.jpg', 'a.jpg', 'd.jpg']);
    expect(albums).toEqual([{ name: 'Rome', description: 'x'.repeat(500), count: 1 }]);
  });

  it('gives a file without an extension its full name', async () => {
    const zip = await makeZip({
      [`${YEAR}/Boat at the lake`]: 'bytes',
      [`${YEAR}/Boat at the lake.json`]: JSON.stringify(details('Boat at the lake')),
    });
    const { items } = await readTakeout([zip], () => {});
    expect(items.map(({ name }) => name)).toEqual(['Boat at the lake']);
  });

  it('puts the most recent first, and those without a date before them', async () => {
    const at = (timestamp: number) => ({ photoTakenTime: { timestamp: String(timestamp) } });
    const { items } = await readTakeout([
      await makeZip({
        [`${YEAR}/old.jpg`]: 'old',
        [`${YEAR}/old.jpg.json`]: { title: 'old.jpg', ...at(TAKEN - 9000) },
        [`${YEAR}/undated.jpg`]: 'undated',
        [`${YEAR}/new.jpg`]: 'new',
        [`${YEAR}/new.jpg.json`]: { title: 'new.jpg', ...at(TAKEN) },
        [`${YEAR}/unknown.jpg`]: 'unknown',
      }),
    ]);
    expect(items.map(({ name }) => name)).toEqual([
      'undated.jpg',
      'unknown.jpg',
      'new.jpg',
      'old.jpg',
    ]);
  });

  it('names an album as a collection can be named', async () => {
    const { albums } = await readTakeout([
      await makeZip({
        [`${YEAR}/a.jpg`]: 'a',
        [`${YEAR}/a.jpg.json`]: details('a.jpg'),
        [`${ROME}/a.jpg`]: 'a',
        [`${ROME}/metadata.json`]: album(` 2019/2020\\Rome\n${'x'.repeat(84)} and more`),
      }),
    ]);
    expect(albums.map(({ name }) => name)).toEqual([`2019-2020-Rome ${'x'.repeat(84)}`]);
  });

  it('finds nothing in a ZIP without Google Photos', async () => {
    const plan = await readTakeout([await makeZip({ 'Takeout/Contacts/All/a.jpg': 'a' })]);
    expect(plan).toMatchObject({ items: [], albums: [], outside: 1 });
    expect(await readTakeout([])).toMatchObject({ items: [], outside: 0 });
  });

  it('counts the photos and videos of other products, unless they are in Google Photos too', async () => {
    const plan = await readTakeout([
      await makeZip({
        [`${YEAR}/a.jpg`]: 'in both',
        [`${YEAR}/a.jpg.json`]: details('a.jpg'),
        'Takeout/Chat/a (1).jpg': 'in both',
        'Takeout/Chat/Trip/b.HEIC': 'only in Chat',
        'Takeout/Chat/Trip/copy of b.HEIC': 'only in Chat',
        'Takeout/Chat/clip.mp4': 'film',
        'Takeout/Chat/report.pdf': 'document',
        'Takeout/Chat/no extension': 'something',
      }),
    ]);
    expect(plan).toMatchObject({ outside: 2, trashed: 0, withoutDetails: 0 });
    expect(plan.items.map((item) => item.name)).toEqual(['a.jpg']);
  });

  describe('Google Drive', () => {
    const names = (items: { name: string }[]) => items.map(({ name }) => name);
    const ALL = { media: true, other: true };

    it('sorts its files in two kinds, over several ZIPs, without the copies', async () => {
      const { drive, items, outside } = await readTakeout([
        await makeZip({
          'Takeout/Drive/b.HEIC': 'picture',
          'Takeout/Drive/Trip/copy of b.HEIC': 'picture',
          'Takeout/Drive/clip.mp4': 'film',
          'Takeout/Drive/no extension': 'something',
          'Takeout/Drive/.DS_Store': 'x',
        }),
        await makeZip({ 'Takeout/Drive/Work/2024/report.pdf': 'document' }),
      ]);
      expect(names(drive.media)).toEqual(['b.HEIC', 'clip.mp4']);
      expect(names(drive.other)).toEqual(['no extension', 'report.pdf']);
      expect([items, outside]).toEqual([[], 0]);
    });

    it('takes a .json file and an old export kept there as files, never as details', async () => {
      const kept = 'Takeout/Drive/Backup/Takeout/Google Photos/Photos from 2019';
      const plan = await readTakeout([
        await makeZip({
          [`${YEAR}/a.jpg`]: 'a',
          [`${YEAR}/a.jpg.json`]: details('a.jpg'),
          'Takeout/Drive/settings.json': { title: 'Mine', access: 'private' },
          [`${kept}/old.jpg`]: 'old',
          [`${kept}/old.jpg.json`]: details('old.jpg', { trashed: true }),
          [`${kept}/lost.jpg.json`]: details('lost.jpg'),
        }),
      ]);
      expect(plan).toMatchObject({ albums: [], trashed: 0, missing: 0, outside: 0 });
      expect(names(plan.items)).toEqual(['a.jpg']);
      expect(names(plan.drive.media)).toEqual(['old.jpg']);
      expect(names(plan.drive.other)).toEqual(['settings.json', 'old.jpg.json', 'lost.jpg.json']);
    });

    // As Google writes one, in a real export.
    const shortcut = (name: string) =>
      `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<!-- This is an automatically generated file. -->\n<TITLE>Shortcut</TITLE>\n<DL><p>\n<DT><H3>${name}</H3>\n<A HREF="https://drive.google.com/open?id=1" ADD_DATE="1">${name}</A>`;

    it('leaves out its trash, whatever the language, and says how much', async () => {
      const plan = await readTakeout([
        await makeZip({
          'Takeout/Drive/a.txt': 'a',
          'Takeout/Drive/Corbeille/b.txt': 'b',
          'Takeout/Drive/Corbeille/Old/c.jpg': 'c',
          'Takeout/Drive/Papierkorb/d.txt': 'd',
          // Not the trash itself.
          'Takeout/Drive/Trash.txt': 'e',
          'Takeout/Drive/Work/Trash/f.txt': 'f',
        }),
      ]);
      expect(plan.trashed).toBe(3);
      expect(names(plan.drive.media)).toEqual([]);
      expect(names(plan.drive.other)).toEqual(['a.txt', 'Trash.txt', 'f.txt']);
    });

    it('leaves out shortcuts, but no page or bookmarks of the person', async () => {
      const bookmarks = shortcut('x').replace('Shortcut', 'Bookmarks');
      const zip = await makeZip({
        'Takeout/Drive/unreadable.html': shortcut('unreadable'),
        'Takeout/Drive/a.jpg.html': shortcut('a.jpg'),
        'Takeout/Drive/page.html': '<!DOCTYPE html><title>Shortcut</title>',
        'Takeout/Drive/bookmarks.html': bookmarks,
        'Takeout/Drive/long.html': shortcut('x'.repeat(20_000)),
      });
      const bytes = new Uint8Array(await zip.arrayBuffer());
      bytes[0] = 0; // The first file, not the list of them.
      const { drive, trashed } = await readTakeout([new File([bytes], zip.name)]);
      expect(names(drive.other).sort()).toEqual([
        'bookmarks.html',
        'long.html',
        'page.html',
        'unreadable.html',
      ]);
      expect(trashed).toBe(0);
    });

    it('is not an album of the same name', async () => {
      const { albums, drive } = await readTakeout([
        await makeZip({
          [`${YEAR}/a.jpg.json`]: details('a.jpg'),
          'Takeout/Google Photos/Drive/a.jpg': 'a',
          'Takeout/Google Photos/Drive/metadata.json': album('Drive'),
        }),
      ]);
      expect(names(albums)).toEqual(['Drive']);
      expect(drive).toEqual({ media: [], other: [] });
    });

    it('adds a file that is in Google Photos too once, with both its collections', async () => {
      const plan = await readTakeout([
        await makeZip({
          'Takeout/Drive/copy.jpg': 'in both',
          'Takeout/Drive/scan.jpg': 'only in Drive',
          'Takeout/Drive/report.pdf': 'document',
          [`${ROME}/a.jpg`]: 'in both',
          [`${ROME}/a.jpg.json`]: details('a.jpg', { favorited: true }),
          [`${ROME}/metadata.json`]: album('Rome'),
        }),
      ]);
      expect(names(plan.drive.media)).toEqual(['scan.jpg']);
      const chosen = (choice: typeof ALL) =>
        chosenItems(plan, choice).map(({ name, albums }) => [name, albums]);
      expect(chosen({ media: false, other: false })).toEqual([['a.jpg', ['Rome']]]);
      expect(chosen({ media: false, other: true })).toEqual([
        ['a.jpg', ['Rome']],
        ['report.pdf', ['Google Drive']],
      ]);
      expect(chosen(ALL)).toEqual([
        ['a.jpg', ['Rome', 'Google Drive']],
        ['scan.jpg', ['Google Drive']],
        ['report.pdf', ['Google Drive']],
      ]);
      expect(chosenItems(plan, ALL)[0]).toMatchObject({
        favorite: true,
        captured: expect.any(String),
      });
    });

    // As in real exports that were asked for more information, without anything of a person's.
    const about = (title: string, changed: string, type = 'text/plain') => ({
      starred: false,
      viewers_can_download: true,
      last_modified_by_any_user: changed,
      content_last_modified: changed,
      created: '2026-01-01T00:00:00.000Z',
      permissions: [],
      title,
      mime_type: type,
    });
    const day = (number: number) => `2021-03-0${number}T05:06:08.000Z`;
    const dated = (items: { name: string; modified?: string }[]) =>
      items.map(({ name, modified }) => [name, modified]);

    it('takes the date of a file from what Google says of it, and leaves that out', async () => {
      const { drive } = await readTakeout([
        await makeZip({
          'Takeout/Drive/a.txt': 'a',
          'Takeout/Drive/a.txt-info.json': about('a.txt', day(9)),
          // The word is in the account's language.
          'Takeout/Drive/b.txt': 'b',
          'Takeout/Drive/b.txt-infos.json': about('b.txt', day(8)),
          // Two files with one name.
          'Takeout/Drive/b(1).txt': 'other b',
          'Takeout/Drive/b.txt-infos(1).json': about('b.txt', day(7)),
          // A long name cuts the word, or is cut itself.
          'Takeout/Drive/03ac31a8-2929-4170-b8bf-6c339509e0c4.vsidx': 'c',
          'Takeout/Drive/03ac31a8-2929-4170-b8bf-6c339509e0c4.vsidx-inf.json': about(
            '03ac31a8-2929-4170-b8bf-6c339509e0c4.vsidx',
            day(6),
          ),
          [`Takeout/Drive/${'x'.repeat(47)}.txt`]: 'd',
          [`Takeout/Drive/${'x'.repeat(46)}.json`]: about(`${'x'.repeat(60)}.txt`, day(5)),
          // Google's own document, beside a folder and a file of the same name.
          'Takeout/Drive/Plan.docx': 'e',
          'Takeout/Drive/Plan-info.json': about(
            'Plan',
            day(4),
            'application/vnd.google-apps.document',
          ),
          'Takeout/Drive/Trip/f.txt': 'f',
          'Takeout/Drive/Trip.txt': 'g',
          'Takeout/Drive/Trip-info.json': about(
            'Trip',
            day(3),
            'application/vnd.google-apps.folder',
          ),
        }),
      ]);
      expect(dated(drive.other)).toEqual([
        ['f.txt', undefined],
        ['Trip.txt', undefined],
        ['a.txt', day(9)],
        ['b.txt', day(8)],
        ['b.txt', day(7)],
        ['03ac31a8-2929-4170-b8bf-6c339509e0c4.vsidx', day(6)],
        [`${'x'.repeat(60)}.txt`, day(5)],
        ['Plan.docx', day(4)],
      ]);
    });

    it('takes the date in the ZIP when Google says nothing, or nothing that makes sense', async () => {
      const files = {
        'Takeout/Drive/a.txt': 'a',
        'Takeout/Drive/b.txt': 'b',
        'Takeout/Drive/b.txt-info.json': about('b.txt', 'soon'),
        'Takeout/Drive/mine-info.json': { title: 'Mine' },
      };
      const dates = Object.fromEntries(Object.keys(files).map((path, i) => [path, day(9 - i)]));
      const { drive } = await readTakeout([await makeZip(files, { dates })]);
      expect(dated(drive.other)).toEqual([
        ['a.txt', day(9)],
        ['b.txt', day(8)],
        ['mine-info.json', day(6)],
      ]);
    });

    it('finds its folder under the name the export gives it', async () => {
      const page = `<h1 class="data-folder-name" data-english-name="DRIVE" data-folder-name="Mein Drive">`;
      const { drive, outside } = await readTakeout([
        await makeZip({ 'Takeout/Mein Drive/a.txt': 'a' }),
        await makeZip({ 'Takeout/archive_browser.html': page }, { name: 'takeout-002.zip' }),
      ]);
      expect([names(drive.other), outside]).toEqual([['a.txt'], 0]);
    });

    it('goes on without that page when it cannot be read', async () => {
      const zip = await makeZip({
        'Takeout/archive_browser.html': 'page',
        'Takeout/Drive/a.txt': 'a',
      });
      const bytes = new Uint8Array(await zip.arrayBuffer());
      bytes[0] = 0; // The page itself, not the list of files.
      const { drive } = await readTakeout([new File([bytes], zip.name)]);
      expect(names(drive.other)).toEqual(['a.txt']);
    });

    it('counts its details and those of the photos as one progress', async () => {
      const progress: number[][] = [];
      await readTakeout(
        [
          await makeZip({
            [`${YEAR}/a.jpg.json`]: details('a.jpg'),
            'Takeout/Drive/a.txt-info.json': about('a.txt', day(1)),
          }),
        ],
        (...step) => progress.push(step),
      );
      expect(progress).toEqual([
        [1, 2],
        [2, 2],
      ]);
    });

    it('reads 10,000 files quickly', async () => {
      const files = Array.from({ length: 10_000 }, (_, i) => [
        `Takeout/Drive/${i % 50}/${i}.txt`,
        `${i}`,
      ]);
      const { drive } = await readTakeout([await makeZip(Object.fromEntries(files))]);
      expect(drive.other).toHaveLength(10_000);
    }, 60_000);
  });

  it('reads 10,000 photos quickly, and reports its progress', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 10_000 }, (_, i) => [
        [`${YEAR}/IMG_${i}.jpg`, `photo ${i}`],
        [`${YEAR}/IMG_${i}.jpg.supplemental-metadata.json`, details(`IMG_${i}.jpg`)],
      ]).flat() as [string, string | object][],
    );
    const zip = await makeZip(files);
    const progress: number[] = [];
    const { items, missing } = await readTakeout([zip], (done, total) =>
      progress.push(done / total),
    );
    expect([items.length, missing]).toEqual([10_000, 0]);
    expect(progress.at(-1)).toBe(1);
  }, 60_000);
});

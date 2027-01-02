// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeZip } from '../import/zips';
import { added, hold, library, reset, server, uploader } from './import-fakes';
import {
  ALBUM,
  button,
  check,
  details,
  fileInput,
  focused,
  heading,
  pick,
  press,
  show,
  year,
  zipOf,
} from './import-screen';

vi.mock('next/navigation', async () => (await import('./import-fakes')).navigationModule);
vi.mock('@uppy/core', async () => ({ default: (await import('./import-fakes')).FakeUppy }));
vi.mock('@uppy/tus', () => ({ default: class {} }));
vi.mock(
  '@/components/shelf/imports/importUploader',
  async () => (await import('./import-fakes')).uploaderModule,
);

beforeEach(() => {
  reset();
  vi.stubGlobal('fetch', vi.fn(server));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const chosen = (count: string) => screen.getByText(new RegExp(`^${count} · `));
const lines = () => screen.queryAllByRole('listitem').map((line) => line.textContent);
const checks = () => library.calls.filter((url) => url.endsWith('duplicates'));
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('choosing the files of an export', () => {
  it('adds more files, counts the same one once and removes them all', async () => {
    await show();
    expect(await heading('Google')).not.toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    const first = await zipOf(1);
    const second = await makeZip(year(2), { name: 'takeout-002.zip' });
    const opened = vi.fn();
    fileInput().addEventListener('click', opened);
    press(/Drop your ZIP files here/);
    expect(opened).toHaveBeenCalled();
    pick(first);
    expect(button(/^1 file · .*Add more$/)).toBeVisible();
    expect(screen.queryByText('Drop your ZIP files here')).toBeNull();
    pick(first, second);
    expect(chosen('2 files')).toBeVisible();
    fireEvent.change(fileInput(), { target: { files: null } });
    expect(chosen('2 files')).toBeVisible();
    button('Remove all').focus();
    press('Remove all');
    expect(button(/Drop your ZIP files here/)).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull());
  });

  it('takes dropped files for the import and leaves the library alone', async () => {
    await show();
    const zip = await zipOf(1);
    const dataTransfer = { files: [zip], types: ['Files'] };
    const zone = button(/Drop your ZIP files here/);
    fireEvent.dragEnter(zone, { dataTransfer });
    expect(zone).toHaveTextContent('Release to add them');
    fireEvent.drop(zone, { dataTransfer });
    expect(chosen('1 file')).toBeVisible();
    await flush();
    expect(checks()).toEqual([]);
    expect(added).not.toHaveBeenCalled();

    // The whole page offers to take them, so beside the zone counts too.
    const second = await makeZip(year(2), { name: 'takeout-002.zip' });
    fireEvent.drop(document.body, { dataTransfer: { files: [second], types: ['Files'] } });
    expect(chosen('2 files')).toBeVisible();
    const own = { files: [second], types: ['Files', 'application/x-pixb-internal-drag'] };
    fireEvent.drop(document.body, { dataTransfer: own });
    fireEvent.drop(document.body, { dataTransfer: { files: [], types: ['text/plain'] } });
    fireEvent.drop(document.body);
    await flush();
    expect(added).not.toHaveBeenCalled();

    press('Change page');
    const other = new File(['bytes'], 'beach.png', { type: 'image/png' });
    fireEvent.drop(document.body, { dataTransfer: { files: [other], types: ['Files'] } });
    await waitFor(() => expect(added).toHaveBeenCalledExactlyOnceWith('beach.png'));
  });

  it('shows that it is reading and takes nothing more meanwhile', async () => {
    await show();
    pick(await zipOf(1));
    press('Continue');
    expect(screen.getByRole('progressbar', { name: /Looking through/ })).toBeInTheDocument();
    expect(button('Continue')).toBeDisabled();
    expect(button('Remove all')).toBeDisabled();
    const late = await makeZip(year(1), { name: 'late.zip' });
    const dataTransfer = { files: [late], types: ['Files'] };
    fireEvent.dragEnter(button(/Add more/), { dataTransfer });
    expect(screen.queryByText('Release to add them')).toBeNull();
    fireEvent.drop(button(/Add more/), { dataTransfer });
    expect(chosen('1 file')).toBeVisible();
    await heading('Ready to import');
  });

  it('names a file that is not a ZIP and takes it out of the list', async () => {
    await show();
    pick(await zipOf(1), new File(['plain words'], 'export.tgz'));
    press('Continue');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('export.tgz isn’t a ZIP file.');
    expect(chosen('1 file')).toBeVisible();
    press('Continue');
    await heading('Ready to import');
  });

  it('names a damaged ZIP so that a good copy can be added', async () => {
    await show();
    const good = await zipOf(2);
    pick(new File([good.slice(0, 80)], good.name));
    press('Continue');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'takeout-001.zip can’t be read. Download it again',
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull());
    await check(good);
    expect(lines()[0]).toMatch(/^2 photos and videos/);
  });

  it('takes out only the damaged one of two files with the same name', async () => {
    await show();
    const good = await zipOf(2);
    pick(good, new File([good.slice(0, 80)], good.name));
    press('Continue');
    await screen.findByRole('alert');
    expect(chosen('1 file')).toBeVisible();
    press('Continue');
    expect(await heading('Ready to import')).toBeVisible();
  });

  it('says when the browser is too old, and keeps the files', async () => {
    await show();
    pick(await makeZip(year(1), { level: 6 }));
    vi.stubGlobal('DecompressionStream', undefined);
    press('Continue');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This browser is too old to open your ZIP files. Update it, or use another one.',
    );
    expect(chosen('1 file')).toBeVisible();
  });

  it('asks for the files again when they can no longer be read', async () => {
    await show();
    const gone = await zipOf(1);
    // Moved or deleted since it was picked: every read of it fails from now on.
    const read = () => Promise.reject(new DOMException('Gone', 'NotFoundError'));
    Object.defineProperties(gone, {
      arrayBuffer: { value: read },
      slice: { value: () => ({ arrayBuffer: read }) },
    });
    pick(gone);
    press('Continue');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your files can’t be read anymore. Add them again.',
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull());
  });

  it('says when there is nothing to add in the files', async () => {
    await show();
    pick(await makeZip({ 'Takeout/Contacts/All/Ana.jpg': 'face' }));
    press('Continue');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We found nothing from Google Photos or Drive',
    );
    expect(chosen('1 file')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Google' })).toBeVisible();
    press('Remove all');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('what was found', () => {
  const album = (names: string[]) =>
    Object.fromEntries(
      names.flatMap((name) => [
        [`${ALBUM} ${name}/metadata.json`, { title: name, access: 'protected' }],
        [`${ALBUM} ${name}/${name}.jpg`, `inside ${name}`],
      ]),
    );
  const trash = (names: string[]) =>
    Object.fromEntries(
      names.flatMap((name) => [
        [`${name}.jpg`, `thrown ${name}`],
        [`${name}.jpg.json`, details(`${name}.jpg`, { trashed: true })],
      ]),
    );

  it('counts one of each in the singular', async () => {
    await show();
    const contact = { 'Takeout/Contacts/All/Ana.jpg': 'face' };
    await check(await makeZip({ ...year(1, trash(['a'])), ...album(['Rome']), ...contact }));
    expect(lines()).toEqual([
      expect.stringMatching(/^2 photos and videos\d+B$/),
      '1 albumbecomes a collection',
      '1 without details from Googlekeeps the date in the file',
      '1 in Google’s trashleft out',
      '1 outside Google Photos and Driveleft out',
    ]);
  });

  it('counts several in the plural', async () => {
    await show();
    await check(await makeZip({ ...year(1, trash(['a', 'b'])), ...album(['Rome', 'Oslo']) }));
    expect(lines()).toEqual([
      expect.stringMatching(/^3 photos and videos/),
      '2 albumsbecome collections',
      '2 without details from Googlekeep the date in the file',
      '2 in Google’s trashleft out',
    ]);
  });

  it('leaves out the lines with nothing to count', async () => {
    await show();
    await check(await zipOf(1));
    expect(lines()).toEqual([expect.stringMatching(/^1 photo or video\d+B$/)]);
  });

  it.each([
    [5, false],
    [6, true],
  ])('with %i details without a photo, warns: %s', async (count, warned) => {
    await show();
    const orphans = Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `lost-${index}.jpg.json`,
        details(`lost-${index}.jpg`),
      ]),
    );
    await check(await makeZip(year(1, orphans)));
    expect(!!screen.queryByText(/Some photos seem to be missing/)).toBe(warned);
  });

  it('shows the room left and warns when the new files do not fit', async () => {
    library.quota = { used: 90, total: 100 };
    await show();
    await check(await zipOf(3));
    expect(lines()[0]).toMatch(/48B · you have 10B free$/);
    expect(await screen.findByText(/^You need 48B, and 10B are free\./)).toBeVisible();
  });

  it.each([
    ['what is not there yet fits', { sizes: [16] }],
    ['the check fails', { checkFails: true }],
  ])('has no room warning when %s', async (_case, change) => {
    library.quota = { used: 90, total: 100 };
    Object.assign(library, change);
    await show();
    await check(await zipOf(3));
    await waitFor(() => expect(checks()).toHaveLength(1));
    await flush();
    expect(screen.queryByText(/^You need/)).toBeNull();
  });

  it.each([
    ['the storage is unlimited', null],
    ['everything fits', { used: 0, total: 1000 }],
  ])('does not check for room when %s', async (_case, limit) => {
    library.quota = limit;
    await show();
    await check(await zipOf(1));
    expect(lines()[0]).toMatch(limit ? /you have 1,000B free$/ : /video\d+B$/);
    await flush();
    expect(checks()).toEqual([]);
  });

  it('goes back on Cancel with the files still chosen', async () => {
    await show();
    await check(await zipOf(1));
    await focused(await heading('Ready to import'));
    press('Cancel');
    await focused(await heading('Google'));
    expect(chosen('1 file')).toBeVisible();
  });

  it('cannot start without an account', async () => {
    await show({ signedIn: false });
    await check(await zipOf(1));
    expect(button('Start import')).toBeDisabled();
  });
});

describe('files from Google Drive', () => {
  const MEDIA = 'Photos and videos in Drive';
  const OTHER = 'Other files in Drive';
  const drive = {
    'Takeout/Drive/scan.jpg': 'a scan',
    'Takeout/Drive/Taxes/2024.pdf': 'a document',
    'Takeout/Drive/notes.json': '{}',
  };
  const both = () => makeZip({ ...year(1), ...drive });
  const toggle = (name: string) => screen.getByRole('switch', { name });
  const on = () =>
    screen
      .queryAllByRole('switch')
      .filter((control) => control.getAttribute('aria-checked') === 'true')
      .map((control) => control.getAttribute('aria-label'));
  /** Names in the order they were sent, and what the import page says once it is through. */
  const sending = () => {
    const names: string[] = [];
    uploader.answer = async (item) => {
      names.push(item.name);
      return item.key;
    };
    return names;
  };

  beforeEach(() => localStorage.clear());

  it('is left out beside Google Photos until someone switches it on', async () => {
    const names = sending();
    await show();
    await check(await both());
    expect(lines().slice(1)).toEqual([
      `${MEDIA}1 file · 6B`,
      `${OTHER}2 files · 12B · 2 without a date get today’s`,
    ]);
    expect(on()).toEqual([]);
    press('Start import');
    await heading('All done');
    expect(names).toEqual(['photo-0.jpg']);
    expect(library.calls.some((url) => url.startsWith('/api/v1/collections'))).toBe(false);
  });

  it.each([
    [['2024.pdf', 'notes.txt'], ''],
    [['2024.pdf'], ' · 1 without a date gets today’s'],
  ])('says how many files get today’s date when only %j have one', async (dated, hint) => {
    const files = { 'Takeout/Drive/2024.pdf': 'a document', 'Takeout/Drive/notes.txt': 'words' };
    const dates = Object.fromEntries(
      dated.map((name) => [`Takeout/Drive/${name}`, '2024-05-06T07:08:09.000Z']),
    );
    await show();
    await check(await makeZip(files, { dates }));
    expect(lines()).toEqual([`${OTHER}2 files · 15B${hint}`]);
  });

  it('comes after the photos and joins its collection', async () => {
    const names = sending();
    await show();
    await check(await both());
    fireEvent.click(toggle(OTHER));
    fireEvent.click(toggle(MEDIA));
    expect(on()).toEqual([MEDIA, OTHER]);
    press('Start import');
    await heading('All done');
    expect(names).toEqual(['photo-0.jpg', 'scan.jpg', '2024.pdf', 'notes.json']);
    expect(library.calls).toContain('/api/v1/collections?q=Google+Drive&order=oldest&page=1');
    expect(library.calls).toContain('/api/v1/collections/c1/members');
  });

  it('is on when there is nothing else, and needs one of the two', async () => {
    await show();
    await check(await makeZip(drive));
    expect(on()).toEqual([MEDIA, OTHER]);
    fireEvent.click(toggle(MEDIA));
    expect(button('Start import')).toBeEnabled();
    fireEvent.click(toggle(OTHER));
    expect(button('Start import')).toBeDisabled();
  });

  it('has nothing to choose with files of one kind only', async () => {
    // Left by another export, stopped halfway: it can't turn off what has no switch.
    localStorage.setItem('pixb-import-drive-1', JSON.stringify({ media: true, other: false }));
    const names = sending();
    await show();
    await check(await makeZip({ 'Takeout/Drive/2024.pdf': 'a document' }));
    expect(screen.queryByRole('switch')).toBeNull();
    press('Start import');
    await heading('All done');
    expect(names).toEqual(['2024.pdf']);
  });

  it('counts in the room it needs only when it is on', async () => {
    library.quota = { used: 80, total: 100 };
    await show();
    await check(await both());
    fireEvent.click(toggle(OTHER));
    expect(await screen.findByText(/^You need 28B, and 20B are free\./)).toBeVisible();
    fireEvent.click(toggle(OTHER));
    await waitFor(() => expect(screen.queryByText(/^You need/)).toBeNull());
  });

  it('keeps the choice of an import that was stopped, and forgets it once done', async () => {
    uploader.answer = hold;
    await show();
    await check(await both());
    fireEvent.click(toggle(OTHER));
    press('Start import');
    await heading('Importing from Google');
    press('Stop');
    await heading('Import stopped');
    press('Import more');

    sending();
    await check(await both());
    expect(on()).toEqual([OTHER]);
    press('Start import');
    await heading('All done');
    press('Import more');
    await check(await both());
    expect(on()).toEqual([]);
  });

  it('does not take the choice of Drive alone to an export with photos', async () => {
    uploader.answer = hold;
    await show();
    await check(await makeZip(drive));
    press('Start import');
    await heading('Importing from Google');
    press('Stop');
    await heading('Import stopped');
    press('Import more');
    await check(await both());
    expect(on()).toEqual([]);
  });

  it('forgets a choice that is turned off again', async () => {
    localStorage.setItem('pixb-import-drive-1', JSON.stringify({ media: true, other: false }));
    uploader.answer = hold;
    await show();
    await check(await both());
    fireEvent.click(toggle(MEDIA));
    press('Start import');
    await heading('Importing from Google');
    expect(localStorage.getItem('pixb-import-drive-1')).toBeNull();
  });

  it('starts from the usual choice when this browser keeps nothing', async () => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    const names = sending();
    await show();
    await check(await both());
    expect(on()).toEqual([]);
    fireEvent.click(toggle(MEDIA));
    press('Start import');
    await heading('All done');
    expect(names).toEqual(['photo-0.jpg', 'scan.jpg']);
  });
});

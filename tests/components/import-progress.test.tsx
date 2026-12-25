// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/en.json';
import { makeZip } from '../import/zips';
import { hold, library, navigation, refuse, reset, server, uploader } from './import-fakes';
import {
  ALBUM,
  button,
  check,
  focused,
  heading,
  press,
  show,
  start,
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

const { pause } = messages.import;
const lines = () => screen.queryAllByRole('listitem').map((line) => line.textContent);
const bar = () => screen.queryByRole('complementary', { name: 'Google Photos' });
const running = () => heading('Importing from Google Photos');
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();

describe('a running import', () => {
  it('shows how far it is and can be stopped', async () => {
    let finish!: (id: string) => void;
    uploader.answer = (item) =>
      item.name === 'photo-0.jpg' ? new Promise((resolve) => (finish = resolve)) : hold();
    await show();
    await start(await zipOf(2));
    await focused(await running());
    expect(screen.getByText('0 of 2')).toBeVisible();
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => finish('1'));
    expect(await screen.findByText('1 of 2')).toBeVisible();
    expect(screen.getByText(messages.import.keepOpen)).toBeVisible();
    noButton('Carry on');
    press('Stop');
    await focused(await heading('Import stopped'));
    expect(screen.getByText(messages.import.stoppedHint)).toBeVisible();
    expect(lines()).toEqual(['1 file added']);
    noButton('Try again');
    press('Import more');
    expect(await heading('Google Photos')).toBeVisible();
    noButton('Continue');
  });

  it('pauses while offline and carries on by itself', async () => {
    await show();
    await check(await zipOf(1));
    library.down = true;
    press('Start import');
    expect(await screen.findByText(pause.offline)).toBeVisible();
    noButton('Carry on');
    library.down = false;
    fireEvent(window, new Event('online'));
    expect(await heading('All done')).toBeVisible();
  });

  it('waits for room until asked to carry on', async () => {
    uploader.answer = refuse(507, 'storageFull');
    await show();
    await start(await zipOf(1));
    expect(await screen.findByText(pause.storageFull)).toBeVisible();
    press('Change page');
    const link = await screen.findByRole('link', { name: /Importing · 0 of 1/ });
    expect(link).toHaveTextContent(pause.storageFull);
    press('Change page');
    let finish = (_id: string) => {};
    uploader.answer = () => new Promise((resolve) => (finish = resolve));
    button('Carry on').focus();
    press('Carry on');
    await waitFor(() => expect(button('Stop')).toHaveFocus());
    finish('1');
    expect(await heading('All done')).toBeVisible();
    expect(lines()).toEqual(['1 file added']);
  });
});

describe('the result', () => {
  it('counts added and already saved files, then leads to the library', async () => {
    library.sizes = [16];
    await show();
    await start(await zipOf(1));
    await focused(await heading('All done'));
    expect(lines()).toEqual(['1 already here']);
    expect(screen.queryByText('What went wrong')).toBeNull();
    press('See your library');
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith('/');
    expect(await heading('Google Photos')).toBeVisible();
  });

  it.each([100, 101])('lists up to a hundred of %i failures and tries again', async (count) => {
    uploader.answer = refuse(415, 'File type not allowed');
    await show();
    await start(await zipOf(count));
    await heading('All done');
    expect(screen.getByText(`${count} couldn’t be added`)).toBeVisible();
    fireEvent.click(screen.getByText('What went wrong'));
    const listed = lines();
    expect(listed).toContain(`photo-1.jpg${messages.shelf.fileTypeNotAllowed}`);
    expect(listed).toHaveLength(count === 101 ? 102 : 101);
    expect(listed.includes('And 1 more')).toBe(count === 101);
    uploader.answer = async () => '1';
    press('Try again');
    expect(await screen.findByText(`${count} files added`)).toBeVisible();
    expect(screen.queryByText('What went wrong')).toBeNull();
  });

  it('names a collection that could not be filled before the files', async () => {
    uploader.answer = refuse(415, 'File type not allowed');
    library.refuseCollections = true;
    library.sizes = [3];
    await show();
    // The only photo of the album is already saved, so it is its collection that fails.
    await start(
      await makeZip({
        ...year(1),
        [`${ALBUM}/metadata.json`]: { title: 'Rome', access: 'protected' },
        [`${ALBUM}/old.jpg`]: 'old',
      }),
    );
    await heading('All done');
    fireEvent.click(screen.getByText('What went wrong'));
    expect(lines()).toEqual([
      '1 already here',
      '1 couldn’t be added',
      `Rome${messages.shelf.collectionAddFailed}`,
      `photo-0.jpg${messages.shelf.fileTypeNotAllowed}`,
    ]);
  });

  it('can try again when only a collection could not be filled', async () => {
    library.refuseCollections = true;
    await show();
    await start(
      await makeZip({
        ...year(1),
        [`${ALBUM}/metadata.json`]: { title: 'Rome', access: 'protected' },
        [`${ALBUM}/new.jpg`]: 'new',
      }),
    );
    await heading('All done');
    expect(lines()).toContain('2 files added');
    library.refuseCollections = false;
    press('Try again');
    await running();
    // Gone while it runs too, so wait for the result to be back first.
    await waitFor(() => noButton('Stop'));
    expect(await heading('All done')).toBeVisible();
    expect(screen.queryByText('What went wrong')).toBeNull();
    noButton('Try again');
  });

  it('refuses an empty file without sending it', async () => {
    let begin!: () => void;
    uploader.ready = new Promise((resolve) => (begin = resolve));
    await show();
    await start(await makeZip(year(1, { 'photo-0.jpg': '' })));
    await running();
    expect(screen.getByRole('progressbar')).toHaveAttribute('max', '1');
    press('Change page');
    expect(await screen.findByRole('progressbar')).toHaveAttribute('max', '1');
    await act(async () => begin());
    press('Change page');
    await heading('All done');
    fireEvent.click(screen.getByText('What went wrong'));
    expect(lines()).toContain(`photo-0.jpg${messages.shelf.fileEmpty}`);
  });
});

describe('the line on other pages', () => {
  it('follows the import everywhere but on its own page', async () => {
    let finish!: (id: string) => void;
    uploader.answer = () => new Promise((resolve) => (finish = resolve));
    await show();
    expect(bar()).toBeNull();
    press('Change page');
    expect(bar()).toBeNull();
    press('Change page');
    await heading('Google Photos');
    await start(await zipOf(1));
    await running();
    expect(bar()).toBeNull();
    press('Change page');
    const link = await screen.findByRole('link', { name: /Importing · 0 of 1/ });
    expect(link).toHaveAttribute('href', '/settings?tab=import');
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => finish('1'));
    expect(await screen.findByRole('link', { name: 'Import finished' })).toBeVisible();
    press('Change page');
    await waitFor(() => expect(bar()).toBeNull());
    press('Change page');
    await waitFor(() => expect(bar()).not.toBeNull());
    fireEvent.click(button('Dismiss'));
    await waitFor(() => expect(bar()).toBeNull());
  });

  it('opens in another tab while signed out, so the import is not lost', async () => {
    uploader.answer = refuse(401, 'Unauthorized');
    await show();
    await check(await zipOf(1));
    library.signedOut = true;
    press('Start import');
    expect(await screen.findByText(pause.unauthorized)).toBeVisible();
    press('Change page');
    const link = await screen.findByRole('link', { name: /Importing · 0 of 1/ });
    expect(link).toHaveAttribute('target', '_blank');
    library.signedOut = false;
    uploader.answer = async () => '1';
    fireEvent(window, new Event('online'));
    expect(await screen.findByRole('link', { name: 'Import finished' })).not.toHaveAttribute(
      'target',
    );
  });

  it('says when the import was stopped', async () => {
    uploader.answer = hold;
    await show();
    await start(await zipOf(2));
    await running();
    press('Stop');
    await heading('Import stopped');
    press('Change page');
    expect(await screen.findByRole('link', { name: 'Import stopped' })).toBeVisible();
  });

  it('leaves the focus alone when the import ends by itself', async () => {
    let finish!: (id: string) => void;
    uploader.answer = () => new Promise((resolve) => (finish = resolve));
    await show();
    await start(await zipOf(1));
    await running();
    await waitFor(() => expect(finish).toBeDefined());
    button('Change page').focus();
    await act(async () => finish('1'));
    await heading('All done');
    expect(button('Change page')).toHaveFocus();
  });

  it('keeps a few lines for a thousand files', async () => {
    uploader.answer = hold;
    await show();
    await check(await zipOf(1000));
    expect(lines()).toHaveLength(2);
    expect(screen.queryByText(/photo-\d/)).toBeNull();
    press('Start import');
    await running();
    expect(screen.getByText('0 of 1,000')).toBeVisible();
    expect(lines()).toEqual([]);
    press('Stop');
    await heading('Import stopped');
    press('Import more');
    uploader.answer = async (item) => item.key;
    await start(await zipOf(1000));
    await heading('All done');
    expect(lines()).toEqual(['1,000 files added']);
    expect(screen.queryByText(/photo-\d/)).toBeNull();
  }, 30_000);
});

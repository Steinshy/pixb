// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';

const state = vi.hoisted(() => ({ added: [] as { name: string; collection: unknown }[] }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }));
vi.mock('@uppy/tus', () => ({ default: class {} }));
vi.mock('@uppy/core', () => ({
  default: class {
    use() {}
    on() {}
    getFiles() {
      return [];
    }
    addFile(file: { name: string; meta: { collection: unknown } }) {
      state.added.push({ name: file.name, collection: file.meta.collection });
    }
    destroy() {}
  },
}));
import { ShelfUploads, useShelfUploads } from '@/components/shelf/ShelfUploads';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
/** What the library holds: contents by file name. */
let library: Record<string, string>;
let members: { url: string; ids: string[] }[];
let failMembers: boolean;
let holdHashes: Promise<void> | undefined;
let duplicatesDown: boolean;
const reply = (body: unknown, status = 200) => Response.json(body, { status });

beforeEach(() => {
  state.added = [];
  library = { 'old boat.jpg': 'boat', 'old lake.jpg': 'lake' };
  members = [];
  failMembers = false;
  duplicatesDown = false;
  holdHashes = undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      const body = options?.body ? JSON.parse(String(options.body)) : null;
      if (url === '/api/v1/medias/duplicates') {
        if (duplicatesDown) return reply({}, 503);
        if (body.files.some((file: { hash?: string }) => file.hash)) await holdHashes;
        return reply({
          matches: body.files.map(({ size, hash }: { size: number; hash?: string }) => {
            const found = Object.entries(library).find(
              ([, text]) => text.length === size && (!hash || sha(text) === hash),
            );
            return found
              ? {
                  id: found[0],
                  name: found[0],
                  mime: 'text/plain',
                  kind: 'document',
                  size: String(size),
                  links: { thumbnail: null },
                }
              : null;
          }),
        });
      }
      if (url.endsWith('/members')) {
        if (failMembers) return reply({}, 500);
        members.push({ url, ids: body.ids });
        return reply({});
      }
      return reply({ attributes: { quota: null } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Choose() {
  const uploads = useShelfUploads();
  return (
    <>
      <span data-testid="revision">{uploads.revision}</span>
      <button onClick={() => uploads.choose()}>Library</button>
      <button onClick={() => uploads.choose('12')}>Collection</button>
    </>
  );
}
function select(files: Record<string, string>, into = 'Library') {
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <ShelfUploads>
        <Choose />
      </ShelfUploads>
    </NextIntlClientProvider>,
  );
  pick(files, into);
}
function pick(files: Record<string, string>, into = 'Library') {
  fireEvent.click(screen.getByRole('button', { name: into }));
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: Object.entries(files).map(([name, text]) => new File([text], name)) },
  });
}
const names = () => state.added.map(({ name }) => name);
const button = (name: string) => screen.getByRole('button', { name });
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

it('asks once about a whole selection and uploads the new files without waiting', async () => {
  select({ 'a.jpg': 'boat', 'b.jpg': 'lake', 'new.jpg': 'something else' });
  expect(
    await screen.findByRole('dialog', { name: '2 files are already in your library' }),
  ).toBeInTheDocument();
  expect(names()).toEqual(['new.jpg']);
  expect(screen.getByText('old boat.jpg')).toBeInTheDocument();
  fireEvent.click(button('Skip them'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await pause();
  expect(names()).toEqual(['new.jpg']);
  expect(members).toEqual([]);
});

it('uploads a file of the same size but other contents without asking', async () => {
  select({ 'a.jpg': 'goat' });
  await waitFor(() => expect(names()).toEqual(['a.jpg']));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps both when asked to', async () => {
  select({ 'a.jpg': 'boat' }, 'Collection');
  await screen.findByRole('dialog', { name: 'This file is already in your library' });
  fireEvent.click(button('Keep both'));
  await waitFor(() => expect(state.added).toEqual([{ name: 'a.jpg', collection: '12' }]));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(members).toEqual([]);
});

it('puts the files already there in the collection they were added to', async () => {
  select({ 'a.jpg': 'boat', 'again.jpg': 'boat' }, 'Collection');
  await screen.findByRole('dialog');
  failMembers = true;
  fireEvent.click(button('Skip them'));
  expect(await screen.findByText(messages.shelf.collectionAddFailed)).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  failMembers = false;
  const before = Number(screen.getByTestId('revision').textContent);
  fireEvent.click(button('Skip them'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(members).toEqual([{ url: '/api/v1/collections/12/members', ids: ['old boat.jpg'] }]);
  expect(Number(screen.getByTestId('revision').textContent)).toBe(before + 1);
  expect(names()).toEqual([]);
});

it('uploads everything when the library cannot be compared', async () => {
  duplicatesDown = true;
  select({ 'a.jpg': 'boat' });
  await waitFor(() => expect(names()).toEqual(['a.jpg']));
});

it('uploads empty files as before, so the server can explain them', async () => {
  select({ 'empty.txt': '' });
  await waitFor(() => expect(names()).toEqual(['empty.txt']));
});

it('shows a long comparison, warns before leaving and lets other files through', async () => {
  let release = () => {};
  holdHashes = new Promise((resolve) => (release = resolve));
  select({ 'a.jpg': 'boat' });
  expect(
    await screen.findByText(messages.shelf.uploadChecking, {}, { timeout: 3000 }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).toBeNull();
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  expect(leaving.defaultPrevented).toBe(true);
  pick({ 'other.jpg': 'another file' });
  await waitFor(() => expect(names()).toEqual(['other.jpg']));
  await act(async () => release());
  await screen.findByRole('dialog');
});

it('uploads the files when comparing them fails midway', async () => {
  holdHashes = Promise.reject(new TypeError('offline'));
  select({ 'a.jpg': 'boat' });
  await waitFor(() => expect(names()).toEqual(['a.jpg']));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('takes closing the question as skipping the files', async () => {
  select({ 'a.jpg': 'boat' });
  await screen.findByRole('dialog');
  fireEvent.click(button('Close'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(names()).toEqual([]);
});

it('asks one question after the other for separate selections', async () => {
  select({ 'a.jpg': 'boat' });
  await screen.findByRole('dialog');
  pick({ 'b.jpg': 'lake' });
  await pause();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.click(button('Skip it'));
  expect(await screen.findByText('old lake.jpg')).toBeInTheDocument();
  expect(screen.queryByText('old boat.jpg')).toBeNull();
});

it('compares nothing once the page closed', async () => {
  const read = vi.spyOn(Blob.prototype, 'slice');
  let answer = (_response: Response) => {};
  const fetched = vi.mocked(fetch);
  const usual = fetched.getMockImplementation()!;
  fetched.mockImplementation((url, options) =>
    url === '/api/v1/medias/duplicates'
      ? new Promise<Response>((resolve) => (answer = resolve))
      : usual(url, options),
  );
  select({ 'a.jpg': 'boat' });
  await pause();
  cleanup();
  answer(reply({ matches: [{ id: 'old boat.jpg' }] }));
  await pause();
  expect(read).not.toHaveBeenCalled();
  expect(names()).toEqual([]);
  read.mockRestore();
});

it('forgets a comparison that ends after the page closed', async () => {
  let release = () => {};
  holdHashes = new Promise((resolve) => (release = resolve));
  select({ 'a.jpg': 'goat' });
  await pause();
  cleanup();
  release();
  await pause();
  expect(names()).toEqual([]);
});

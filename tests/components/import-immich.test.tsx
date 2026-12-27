// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerImport } from '@/types/import';
import { library, navigation, reset, server } from './import-fakes';
import { button, focused, heading, press, show } from './import-screen';

vi.mock('next/navigation', async () => (await import('./import-fakes')).navigationModule);
vi.mock('@uppy/core', async () => ({ default: (await import('./import-fakes')).FakeUppy }));
vi.mock('@uppy/tus', () => ({ default: class {} }));

const URL = '/api/v1/imports';
const running = (fields: Partial<ServerImport> = {}): ServerImport => ({
  source: 'immich',
  state: 'running',
  phase: 'files',
  waiting: null,
  counts: { total: 9812, added: 3204, existing: 0, failed: 0 },
  problems: [],
  error: null,
  missingBytes: 0,
  unsettled: false,
  startedAt: '2026-12-24T10:00:00.000Z',
  ...fields,
});
/** What the server answers to anything but a plain look at the import. */
let answer: (url: string, options: RequestInit) => Response | Promise<Response>;
const sent = vi.fn();
const refuse =
  (code: string, status = 422, items?: object) =>
  () =>
    Response.json({ message: 'no', code, items }, { status });

beforeEach(() => {
  reset();
  sent.mockReset();
  library.immich = { immichUrl: 'http://photos.example.org:2283', import: null };
  answer = (_url, { method }) => {
    if (method === 'DELETE') library.immich.import = null;
    return Response.json(library.immich);
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit = {}) => {
      if (!url.startsWith(URL) || (options.method ?? 'GET') === 'GET') return server(url, options);
      sent(options.method, url, options.body && JSON.parse(String(options.body)));
      return answer(url, options);
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});
const typeKey = (value = 'my-key') =>
  fireEvent.change(screen.getByLabelText('Immich key'), { target: { value } });
const lines = () => screen.queryAllByRole('listitem').map((line) => line.textContent);
async function connect() {
  await show();
  press('Choose Immich');
  typeKey();
  press('Connect');
}

describe('choosing a source', () => {
  it('goes to either one and back', async () => {
    await show();
    expect(await heading('Where are your photos?')).toBeVisible();
    button('Choose Google Photos').focus();
    press('Choose Google Photos');
    await focused(await heading('Google Photos'));
    press('Back');
    press('Choose Immich');
    expect(await heading('Immich')).toBeVisible();
    expect(screen.getByText('photos.example.org:2283')).toBeVisible();
    for (const line of [
      'asset.read See your photos and videos',
      'asset.download Get the originals',
      'album.read Find your albums',
      'user.read Recognize your account',
    ])
      expect(lines()).toContain(line);
    expect(screen.getByRole('link', { name: 'Open API keys' })).toHaveAttribute(
      'href',
      'http://photos.example.org:2283/user-settings?isOpen=api-keys',
    );
    // The link may not open from here, so the way there is written out too.
    expect(screen.getByText(/^Or open Account settings, then API keys\./)).toBeVisible();
    expect(screen.getByLabelText('Immich key')).toHaveAccessibleDescription(
      'PixB forgets the key when the import ends.',
    );
    press('Back');
    expect(await heading('Where are your photos?')).toBeVisible();
  });
  it('offers Immich to people only once it is set up, and leads an administrator there', async () => {
    library.immich.immichUrl = '';
    const { unmount } = await show();
    expect(await heading('Google Photos')).toBeVisible();
    expect(screen.queryByText('Immich')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    unmount();
    await show({ role: 'admin' });
    expect(screen.getByText('Add the address of your Immich server first')).toBeVisible();
    press('Set the address');
    expect(navigation.push).toHaveBeenCalledWith('/settings?tab=instance');
  });
  it('shows only the error when the server does not answer, and can ask again', async () => {
    library.down = true;
    await show();
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Google Photos' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Drop your ZIP files here/ })).toBeNull();
    library.down = false;
    press('Try again');
    expect(await heading('Where are your photos?')).toBeVisible();
  });
});

describe('connecting', () => {
  it('shows what the key gives access to, then starts and forgets the key', async () => {
    library.quota = { used: 0, total: 5_000_000 };
    const stop = answer;
    answer = (url, options) => {
      if (options.method === 'DELETE') return stop(url, options);
      return url.endsWith('/check')
        ? Response.json({ version: '4.0.1', albums: 2, bytesUsed: 9_000_000 })
        : Response.json(
            { import: running({ phase: 'counting', waiting: 'turn' }) },
            { status: 201 },
          );
    };
    await connect();
    expect(await screen.findByText(/^About .* in Immich · you have .* free$/)).toBeVisible();
    expect(lines()).toEqual(['2 albumsbecome collections']);
    expect(screen.getByText(/This may not all fit/)).toBeVisible();
    press('Cancel');
    expect(screen.getByLabelText('Immich key')).toHaveValue('my-key');
    press('Connect');
    await waitFor(() => button('Start import'));
    press('Start import');
    expect(await heading('Importing from Immich')).toBeVisible();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(
      screen.getByText('Your import starts as soon as no other import is running.'),
    ).toBeVisible();
    expect(sent).toHaveBeenLastCalledWith('POST', URL, { source: 'immich', key: 'my-key' });
    press('Stop');
    await heading('Where are your photos?');
    press('Choose Immich');
    expect(screen.getByLabelText('Immich key')).toHaveValue('');
  });
  it('says little when Immich does not know the size, or nothing limits it', async () => {
    answer = () => Response.json({ version: '4.0.1', albums: 0, bytesUsed: null });
    await connect();
    await waitFor(() => button('Start import'));
    expect(screen.queryByText(/in Immich/)).toBeNull();
    expect(lines()).toEqual([]);
    press('Cancel');
    answer = () => Response.json({ version: '4.0.1', albums: 0, bytesUsed: 9_000_000 });
    press('Connect');
    expect(await screen.findByText(/^About [^·]* in Immich$/)).toBeVisible();
    expect(screen.queryByText(/may not all fit/)).toBeNull();
  });
  it.each([
    [refuse('keyRefused'), 'Immich didn’t accept this key.'],
    [refuse('unreachable'), 'Can’t reach Immich right now.'],
    [refuse('unsupportedVersion'), /Versions 2 to 4 work/],
    [refuse('importRunning', 409), 'An import is already running.'],
    [
      refuse('permissionMissing', 422, { permission: ['album.read'] }),
      'This key needs one more permission: album.read',
    ],
    [refuse('permissionMissing'), /no longer allows everything/],
    [refuse('rateLimited', 429), /Too many/i],
    [() => Promise.reject(new TypeError('offline')), /.+/],
  ])('explains a refusal and keeps what was typed (%#)', async (refusal, text) => {
    answer = refusal;
    await connect();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    await focused(alert);
    expect(screen.getByLabelText('Immich key')).toHaveValue('my-key');
    expect(button('Connect')).toBeEnabled();
  });
});

describe('following an import', () => {
  it('shows how far it is, also after coming back, and only asks while it can be seen', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    library.immich.import = running();
    await show();
    expect(await heading('Importing from Immich')).toBeVisible();
    expect(screen.getByText('3,204 of 9,812')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Importing from Immich' })).toHaveValue(
      3204 / 9812,
    );
    expect(screen.getByText('You can close PixB. The import carries on.')).toBeVisible();
    const asked = () => library.calls.filter((url) => url === URL).length;
    const before = asked();
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    expect(asked()).toBe(before);
    library.immich.import = running({ phase: 'albums', waiting: 'retry' });
    seen.mockRestore();
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByText('Filling your collections…')).toBeVisible();
    expect(screen.getByRole('progressbar')).toHaveValue(1);
    expect(screen.getByText(/The import is paused/)).toBeVisible();
    library.down = true;
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByText('Filling your collections…')).toBeVisible();
    library.down = false;
    library.immich.import = running({ state: 'done' });
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(await heading('All done')).toBeVisible();
    const end = asked();
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    expect(asked()).toBe(end);
  });
  it('has an empty bar while nothing is counted yet', async () => {
    library.immich.import = running({ counts: { ...running().counts, total: 0, added: 0 } });
    await show();
    expect(screen.getByRole('progressbar')).toHaveValue(0);
  });
  it('stays stopped when an older answer comes in late', async () => {
    library.immich.import = running();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await show();
    let late!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    answer = () => {
      library.immich.import = running({ state: 'cancelled' });
      return Response.json(library.immich);
    };
    press('Stop');
    expect(await heading('Import stopped')).toBeVisible();
    expect(screen.getByText(/Enter your key again to carry on/)).toBeVisible();
    await act(async () => late(Response.json({ ...library.immich, import: running() })));
    expect(await heading('Import stopped')).toBeVisible();
  });
  it('says when it could not be stopped', async () => {
    library.immich.import = running();
    await show();
    answer = refuse('requestFailed', 500);
    press('Stop');
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeVisible();
    expect(button('Stop')).toBeEnabled();
  });
});

describe('the result', () => {
  it('counts everything, names the problems, and leads to the library', async () => {
    library.immich.import = running({
      state: 'done',
      unsettled: true,
      counts: { total: 130, added: 5, existing: 2, failed: 4 },
      problems: [
        { name: 'a.mov', reason: 'tooLarge' },
        { name: 'b.jpg', reason: 'unavailable' },
        { name: 'c.jpg', reason: 'refused' },
        { name: 'Summer', reason: 'albumIncomplete' },
      ],
    });
    await show();
    expect(await heading('All done')).toBeVisible();
    expect(screen.getByText(/some photos may be missing/)).toBeVisible();
    expect(lines().slice(0, 3)).toEqual(['5 files added', '2 already here', '4 couldn’t be added']);
    fireEvent.click(screen.getByText('What went wrong'));
    expect(lines().slice(3)).toEqual([
      'a.movThis file is larger than the upload limit.',
      'b.jpgImmich couldn’t send this file.',
      'c.jpgThis file can’t be added.',
      'SummerSome files of this album are missing.',
      'And 1 more',
    ]);
    press('See your library');
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/'));
    expect(sent).toHaveBeenCalledWith('DELETE', URL, undefined);
  });
  it('asks for the key again to try the failed ones, or starts over with another source', async () => {
    const done = running({ state: 'done', counts: { ...running().counts, failed: 1 } });
    library.immich.import = done;
    await show();
    press('Try again');
    expect(await heading('Immich')).toBeVisible();
    cleanup();
    library.immich.import = { ...done, counts: { ...done.counts, failed: 0 } };
    await show();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText('What went wrong')).toBeNull();
    press('Import more');
    expect(await heading('Where are your photos?')).toBeVisible();
  });
  it.each([
    ['keyRefused', 'Immich didn’t accept this key.'],
    ['permissionMissing', /no longer allows everything/],
    ['unreachable', 'Can’t reach Immich right now.'],
    ['unsupportedVersion', /isn’t supported/],
    ['addressChanged', /address changed/],
    ['quotaExceeded', /You need 12(\.0)? GB more/],
    ['storageFull', /Ask the administrator/],
    ['interrupted', /wrong on our side/],
  ] as const)('explains why it ended: %s', async (error, text) => {
    library.immich.import = running({ state: 'failed', error, missingBytes: 12 * 1024 ** 3 });
    await show();
    expect(await heading('Import stopped')).toBeVisible();
    expect(screen.getByText(text)).toBeVisible();
    expect(button('Carry on')).toHaveClass('primary-button');
    expect(button('See your library')).not.toHaveClass('primary-button');
    press('Carry on');
    expect(await heading('Immich')).toBeVisible();
  });
  it('cannot carry on without a server to connect to', async () => {
    library.immich = {
      immichUrl: '',
      import: running({ state: 'failed', error: 'addressChanged' }),
    };
    await show();
    expect(screen.queryByRole('button', { name: 'Carry on' })).toBeNull();
  });
});

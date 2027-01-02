import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firstLines, textFileReader } from '@/lib/utils/textFile';

const PIECE = 64 * 1024;
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** Answers byte ranges of `bytes` like PixB's file routes. */
function serve(content: string | Uint8Array) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  fetchMock.mockImplementation(async (_url: string, init: { headers: { Range: string } }) => {
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.Range)!.map(Number);
    if (from >= bytes.length) return new Response(null, { status: 416 });
    const end = Math.min(to, bytes.length - 1);
    return new Response(bytes.slice(from, end + 1), {
      status: 206,
      headers: { 'Content-Range': `bytes ${from}-${end}/${bytes.length}` },
    });
  });
}
const reader = () => textFileReader('/preview/1', new AbortController().signal);
async function readAll() {
  const next = reader();
  const pieces: string[] = [];
  for (;;) {
    const { text, last } = await next();
    pieces.push(text);
    if (last) return pieces;
  }
}

it('reads a short file at once, with every kind of line ending', async () => {
  serve('one\r\ntwo\rthree\n\nfour');
  expect(await readAll()).toEqual(['one\ntwo\nthree\n\nfour']);
});

it('reads a long file in pieces that end with a whole line and lose nothing', async () => {
  const content = Array.from({ length: 20_000 }, (_, line) => `Line ${line}: déjà vu`).join('\n');
  serve(content);
  const pieces = await readAll();
  expect(pieces.length).toBeGreaterThan(2);
  expect(pieces.slice(0, -1).every((piece) => piece.endsWith('\n'))).toBe(true);
  expect(pieces.join('')).toBe(content);
});

it('stops exactly at the end of a file that fills its last piece', async () => {
  serve('a'.repeat(PIECE * 2));
  expect((await readAll()).join('')).toHaveLength(PIECE * 2);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('keeps a letter that two pieces share', async () => {
  const content = `${'a'.repeat(PIECE - 1)}é fin`;
  serve(content);
  expect((await readAll()).join('')).toBe(content);
});

it('reads older Windows files, down to an accent at the very end', async () => {
  serve(new Uint8Array([0x63, 0x61, 0x66, 0xe9]));
  expect(await readAll()).toEqual(['café']);
});

it.each([
  ['is empty', () => serve('')],
  ['is not text', () => serve(new Uint8Array([65, 0, 66]))],
  ['is not text in any encoding', () => serve(new Uint8Array([0xe9, 0, 66]))],
  ['would arrive whole', () => fetchMock.mockResolvedValue(new Response('All', { status: 200 }))],
])('refuses a file that %s', async (_case, prepare) => {
  prepare();
  await expect(reader()()).rejects.toThrow();
});

it('reads the same piece again after a failure', async () => {
  const content = 'word\n'.repeat(PIECE / 4);
  serve(content);
  const next = reader();
  const first = await next();
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(next()).rejects.toThrow('Failed to fetch');
  const second = await next();
  expect(second.last).toBe(true);
  expect(first.text + second.text).toBe(content);
});

it('never cuts an emoji in half at the end of a line', () => {
  // Half an emoji in the page would differ from what the browser makes of it.
  const line = 'a'.repeat(59);
  expect(firstLines(new TextEncoder().encode(`${line}🎒 and more\nsocks`))).toBe(`${line}\nsocks`);
});

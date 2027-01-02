import path from 'node:path';
import { Writable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  writeError: null as Error | null,
  finalError: null as Error | null,
  space: vi.fn(),
  rm: vi.fn(),
  create: vi.fn(),
}));
vi.mock('fs', () => ({ createWriteStream: state.create }));
vi.mock('fs/promises', () => ({ mkdir: vi.fn(), rm: state.rm }));
vi.mock('@/lib/server/storagePaths', () => ({ getTusStorageDir: async () => '/safe/tus' }));
vi.mock('@/lib/server/storageStatus', () => ({ assertStorageCapacity: state.space }));
import { parseMultipartUpload } from '@/lib/server/uploads/multipart';
beforeEach(() => {
  vi.clearAllMocks();
  state.writeError = null;
  state.finalError = null;
  state.space.mockResolvedValue(undefined);
  state.rm.mockResolvedValue(undefined);
  state.create.mockImplementation(
    () =>
      new Writable({
        write(_chunk, _encoding, callback) {
          callback(state.writeError);
        },
        final(callback) {
          callback(state.finalError);
        },
      }),
  );
});
function request() {
  const form = new FormData();
  form.set('file', new File(['test bytes'], 'test.txt', { type: 'text/plain' }));
  return new Request('http://local/api/v1/uploads', { method: 'POST', body: form });
}
it('rejects low-space admission before opening an upload file', async () => {
  state.space.mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'ENOSPC' }));
  await expect(parseMultipartUpload(request())).rejects.toMatchObject({ code: 'ENOSPC' });
  expect(state.create).not.toHaveBeenCalled();
});
it.each(['ENOSPC', 'EDQUOT', 'EACCES'])(
  'propagates a streamed %s failure without leaving a partial file or crashing',
  async (code) => {
    state.writeError = Object.assign(new Error('write failed'), { code });
    await expect(parseMultipartUpload(request())).rejects.toMatchObject({ code });
    expect(state.rm.mock.calls[0][0].replaceAll('\\', '/')).toMatch(/^\/safe\/tus\/multipart-/);
    expect(state.rm.mock.calls[0][1]).toEqual({ force: true });
    state.writeError = null;
    const result = await parseMultipartUpload(request());
    expect(result.file?.filename).toBe('test.txt');
  },
);
it('cleans a partial file when close/flush fails instead of reporting upload success', async () => {
  state.finalError = Object.assign(new Error('flush failed'), { code: 'ENOSPC' });
  await expect(parseMultipartUpload(request())).rejects.toMatchObject({ code: 'ENOSPC' });
  expect(state.rm).toHaveBeenCalled();
});
it('preserves an asynchronous open error that occurs before the first write', async () => {
  state.create.mockImplementationOnce(() => {
    const stream = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    queueMicrotask(() => stream.destroy(Object.assign(new Error('denied'), { code: 'EACCES' })));
    return stream;
  });
  await expect(parseMultipartUpload(request())).rejects.toMatchObject({ code: 'EACCES' });
});

it.each([
  ['accents', 'filename="été à Paris.jpg"', 'été à Paris.jpg'],
  ['another alphabet and an emoji', 'filename="写真 🌅.png"', '写真 🌅.png'],
  ['a semicolon', 'filename="a;b.jpg"', 'a;b.jpg'],
  ['an equals sign', 'filename="x=1; name=2.jpg"', 'x=1; name=2.jpg'],
  ['an escaped quote', 'filename="say \\"hi\\".jpg"', 'say "hi".jpg'],
  ['no quotes', 'filename=plain.jpg', 'plain.jpg'],
  ['a backslash at its end', 'filename="odd\\"', path.basename('odd\\')],
  ['the encoded form', "filename*=UTF-8''%C3%A9t%C3%A9.jpg", 'été.jpg'],
  ['both forms', 'filename="ete.jpg"; filename*=utf-8\'fr\'%C3%A9t%C3%A9.jpg', 'été.jpg'],
  ['a broken encoded form', "filename*=UTF-8''%E9.jpg", "UTF-8''%E9.jpg"],
])('keeps a file name with %s', async (_label, disposition, expected) => {
  const result = await parseMultipartUpload(
    rawRequest(
      `--test-boundary\r\nContent-Disposition: form-data; name="file"; ${disposition}\r\nContent-Type: image/jpeg\r\n\r\nbytes\r\n--test-boundary--\r\n`,
    ),
  );
  expect(result.file?.filename).toBe(expected);
});

it('reads a hostile name without stalling', async () => {
  const started = performance.now();
  await parseMultipartUpload(
    rawRequest(
      `--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="${'\\'.repeat(16_001)}\r\n\r\nbytes\r\n--test-boundary--\r\n`,
    ),
  );
  expect(performance.now() - started).toBeLessThan(1000);
});

it('still reads a name sent in an older encoding', async () => {
  const body = Buffer.from(
    '--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="\xe9t\xe9.jpg"\r\n\r\nbytes\r\n--test-boundary--\r\n',
    'latin1',
  );
  const result = await parseMultipartUpload(
    new Request('http://local/uploads', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
      body,
    }),
  );
  expect(result.file?.filename).toBe('été.jpg');
});

function rawRequest(
  body: string | string[],
  contentType = 'multipart/form-data; boundary="test-boundary"',
  length?: string,
) {
  const chunks = Array.isArray(body) ? body : [body];
  return new Request('http://local/uploads', {
    method: 'POST',
    headers: { 'content-type': contentType, ...(length ? { 'content-length': length } : {}) },
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }),
    duplex: 'half',
  } as RequestInit);
}
const part = (headers: string, body: string) => `--test-boundary\r\n${headers}\r\n\r\n${body}\r\n`;
const end = '--test-boundary--\r\n';
it('requires a multipart boundary and a request body', async () => {
  await expect(parseMultipartUpload(new Request('http://local'))).rejects.toMatchObject({
    status: 400,
    message: 'Invalid multipart request',
  });
  await expect(
    parseMultipartUpload(
      new Request('http://local', {
        headers: { 'content-type': 'multipart/form-data; boundary=x' },
      }),
    ),
  ).rejects.toMatchObject({ status: 400, message: 'Missing request body' });
});
it('accepts an empty multipart body and handles an absent preamble boundary', async () => {
  expect(await parseMultipartUpload(rawRequest(end))).toEqual({ fields: new Map(), file: null });
  expect(await parseMultipartUpload(rawRequest('nothing here'))).toEqual({
    fields: new Map(),
    file: null,
  });
});
it('parses fields, ignores unnamed parts and malformed headers, and keeps only the first file', async () => {
  const body =
    part('X-Broken\r\nContent-Disposition: form-data; name="title"; invalid', 'Photo') +
    part('X-Other: ignored', 'unnamed') +
    part(
      'Content-Disposition: form-data; name="file"; filename*=photo.png\r\nContent-Type: image/png',
      'pixels',
    ) +
    part('Content-Disposition: form-data; name="second"; filename="second.txt"', 'discard') +
    end;
  const result = await parseMultipartUpload(rawRequest(body, undefined, '500'));
  expect(result.fields.get('title')).toBe('Photo');
  expect(result.fields.size).toBe(1);
  expect(result.file).toMatchObject({ filename: 'photo.png', mimeType: 'image/png', size: 6 });
  expect(state.create).toHaveBeenCalledOnce();
  expect(state.space).toHaveBeenCalledWith('/safe/tus', 500);
  await result.file!.cleanup();
  expect(state.rm).toHaveBeenCalledWith(result.file!.path, { force: true });
});
it('supports boundaries and header separators split across streamed chunks', async () => {
  const header =
    '--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="test.bin"\r\n\r\n';
  const result = await parseMultipartUpload(
    rawRequest(
      [
        header.slice(0, 5),
        header.slice(5, -1),
        header.slice(-1),
        'a'.repeat(100),
        'b'.repeat(100),
        `\r\n${end}`,
      ],
      undefined,
      '-1',
    ),
  );
  expect(result.file).toMatchObject({
    filename: 'test.bin',
    mimeType: 'application/octet-stream',
    size: 200,
  });
  expect(state.space).toHaveBeenNthCalledWith(1, '/safe/tus', 0);
});
it('rejects oversized fields', async () => {
  const body = part('Content-Disposition: form-data; name="large"', 'x'.repeat(65537)) + end;
  await expect(parseMultipartUpload(rawRequest(body))).rejects.toMatchObject({
    status: 413,
    message: 'Multipart field is too large',
  });
});
it('rejects an oversized file and removes its temporary path', async () => {
  await expect(parseMultipartUpload(request(), { maxFileBytes: 3 })).rejects.toMatchObject({
    status: 413,
  });
  expect(state.rm).toHaveBeenCalledWith(expect.any(String), { force: true });
});
it('rechecks capacity during long streaming uploads', async () => {
  const header =
    '--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="test.bin"\r\n\r\n';
  const result = await parseMultipartUpload(
    rawRequest([header, 'a'.repeat(1024 * 1024), 'b'.repeat(1024 * 1024), `\r\n${end}`]),
  );
  expect(result.file?.size).toBe(2 * 1024 * 1024);
  expect(state.space.mock.calls.length).toBeGreaterThanOrEqual(3);
});
it('removes both a completed file and an incomplete following file after malformed input', async () => {
  const body =
    part('Content-Disposition: form-data; name="file"; filename="test.bin"', 'data') +
    '--test-boundary\r\nContent-Disposition: form-data; name="field"\r\n\r\nno closing boundary';
  state.rm.mockRejectedValueOnce(new Error('cleanup denied'));
  await expect(parseMultipartUpload(rawRequest(body))).rejects.toMatchObject({
    status: 400,
    message: 'Malformed multipart request',
  });
  expect(state.rm).toHaveBeenCalledOnce();
});
it('skips a file part without a field name', async () => {
  const body = part('Content-Disposition: form-data; filename="orphan.bin"', 'data') + end;
  expect(await parseMultipartUpload(rawRequest(body))).toEqual({ fields: new Map(), file: null });
  expect(state.create).not.toHaveBeenCalled();
});
it('names a file without a usable basename "upload"', async () => {
  const body = part('Content-Disposition: form-data; name="file"; filename="/"', 'data') + end;
  const result = await parseMultipartUpload(rawRequest(body));
  expect(result.file).toMatchObject({ filename: 'upload', size: 4 });
});
it('tolerates boundaries that are not followed by a line break', async () => {
  const body =
    '--test-boundaryContent-Disposition: form-data; name="a"\r\n\r\none\r\n' +
    '--test-boundaryContent-Disposition: form-data; name="b"\r\n\r\ntwo\r\n' +
    end;
  const result = await parseMultipartUpload(rawRequest(body));
  expect(Object.fromEntries(result.fields)).toEqual({ a: 'one', b: 'two' });
});
it('still reports malformed input when removing the completed file fails', async () => {
  const body =
    part('Content-Disposition: form-data; name="file"; filename="test.bin"', 'data') +
    '--test-boundary\r\nContent-Disposition: form-data; name="field"\r\n\r\nunterminated';
  state.rm.mockRejectedValue(new Error('cleanup denied'));
  await expect(parseMultipartUpload(rawRequest(body))).rejects.toMatchObject({ status: 400 });
});
it('reports an oversized file even when its partial copy cannot be removed', async () => {
  const body =
    part('Content-Disposition: form-data; name="file"; filename="big.bin"', 'too big') + end;
  state.rm.mockRejectedValue(new Error('cleanup denied'));
  await expect(parseMultipartUpload(rawRequest(body), { maxFileBytes: 2 })).rejects.toMatchObject({
    status: 413,
  });
});

const field = (value = '1') => part('Content-Disposition: form-data; name="a"', value);
const filePart = (content: string, filename = 'a.jpg') =>
  part(`Content-Disposition: form-data; name="file"; filename="${filename}"`, content);
const long = 'x'.repeat(17 * 1024);

it.each([
  ['a long text before the first boundary', [long, filePart('bytes') + end]],
  ['a long text and no boundary', [long]],
  ['a long text and a boundary in one chunk', [`${long}\r\n${filePart('bytes')}${end}`]],
  ['an unfinished header block', [`--test-boundary\r\nX-Padding: ${long}`]],
  ['a long header block', [part(`X-Padding: ${long}`, '') + end]],
  ['too many parts', [field().repeat(51) + end]],
  ['too many nameless parts', [part('X-A: 1', '').repeat(51) + end]],
])('refuses %s', async (_, chunks) => {
  await expect(parseMultipartUpload(rawRequest(chunks))).rejects.toMatchObject({ status: 413 });
});

it('removes the file it had already written when it refuses what follows', async () => {
  await expect(
    parseMultipartUpload(rawRequest([filePart('bytes'), field().repeat(50) + end])),
  ).rejects.toMatchObject({ message: 'Multipart request has too many parts' });
  expect(state.rm.mock.calls[0][0].replaceAll('\\', '/')).toMatch(/^\/safe\/tus\/multipart-/);
});

it('takes a long name, many fields and megabytes of file in the chunk that ends a header', async () => {
  const filename = `${'é'.repeat(1000)}.jpg`;
  const content = 'y'.repeat(2 * 1024 * 1024);
  const result = await parseMultipartUpload(
    rawRequest(field().repeat(49) + filePart(content, filename) + end),
  );
  expect(result.file).toMatchObject({ filename, size: content.length });
});

it('keeps nothing of what follows the closing boundary', async () => {
  const joined = vi.spyOn(Buffer, 'concat');
  const trailing = Array<string>(20).fill(long);
  const result = await parseMultipartUpload(rawRequest([field() + end, ...trailing]));
  expect(result.fields.get('a')).toBe('1');
  const sizes = joined.mock.results.map(({ value }) => (value as Buffer).length);
  joined.mockRestore();
  // Never more than one piece of the body at a time.
  expect(Math.max(...sizes)).toBeLessThan(2 * long.length);
});

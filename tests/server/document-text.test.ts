import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  media: { findMany: vi.fn() },
  mediaText: { upsert: vi.fn() },
  mediaJob: { createMany: vi.fn() },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  $transaction: (queries: unknown[]) => Promise.all(queries),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
import {
  hasDocumentText,
  queueDocumentTexts,
  readDocumentText,
  saveDocumentText,
} from '@/lib/server/medias/documentText';
import { documentMatches, documentsContaining, excerpt } from '@/lib/server/documentSearch';

const OFFICE = 'application/vnd.openxmlformats-officedocument.';
const WORD = `${OFFICE}wordprocessingml.document`;
const PDF = 'application/pdf';

function pdf(pages: string[]) {
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  const body = pages
    .map((text, i) => {
      const drawing = text && `BT /F1 16 Tf 30 120 Td (${text}) Tj ET`;
      return `${4 + i * 2} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>endobj
${5 + i * 2} 0 obj<</Length ${drawing.length}>>stream
${drawing}
endstream endobj`;
    })
    .join('\n');
  return `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>endobj
3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
${body}
trailer<</Root 1 0 R>>
%%EOF`;
}
/** A ZIP as Office writes them: compressed parts and a directory at the end. */
function zip(parts: Record<string, string | Buffer>) {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const data = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(8, 10);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(offset, 42);
    files.push(local, Buffer.from(name), data);
    directory.push(record, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
}

// The real worker, the real PDF engine and real archives.
describe('reading documents', () => {
  let dir: string;
  let count = 0;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-text-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));
  const read = async (content: string | Buffer, mime: string) => {
    const file = path.join(dir, String(count++));
    await writeFile(file, content);
    return readDocumentText(file, mime);
  };

  it('reads every page of a PDF', async () => {
    expect(await read(pdf(['Invoice 2041', 'Payment due in May']), PDF)).toBe(
      'Invoice 2041 Payment due in May',
    );
  });

  it.each([
    ['a scan', pdf(['']), PDF],
    ['a damaged PDF', '%PDF-1.4 nothing here', PDF],
    ['a damaged Word file', 'PK not really', WORD],
    [
      'a Word file cut in half',
      zip({ 'word/document.xml': 'x'.repeat(5000) }).subarray(0, 60),
      WORD,
    ],
    ['a photo', 'anything', 'image/jpeg'],
    ['an empty file', '', 'text/plain'],
  ])('finds no words in %s, without failing', async (_, content, mime) => {
    expect(await read(content, mime)).toBe('');
  });

  it('reads Word text as written: split words joined, paragraphs apart, deleted text left out', async () => {
    const document = `<w:document><w:p><w:r><w:t>In</w:t></w:r><w:r><w:t>voice &amp; caf&#233;</w:t></w:r></w:p><w:p><w:t>Second</w:t><w:tab/><w:t>line</w:t><w:del><w:delText>secret</w:delText></w:del></w:p></w:document>`;
    const file = zip({
      'word/document.xml': document,
      'word/footnotes.xml': '<w:p><w:t>A footnote</w:t></w:p>',
      'word/styles.xml': '<w:t>Heading style</w:t>',
    });
    expect(await read(file, WORD)).toBe('Invoice & café Second line A footnote');
  });

  it('reads slides in order, spreadsheet cells and OpenDocument text', async () => {
    const slide = (text: string) => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`;
    const slides = zip({
      'ppt/slides/slide10.xml': slide('last'),
      'ppt/slides/slide2.xml': slide('second'),
      'ppt/slides/slide1.xml': slide('first'),
    });
    expect(await read(slides, `${OFFICE}presentationml.presentation`)).toBe('first second last');
    const sheet = zip({ 'xl/sharedStrings.xml': '<si><t>Rent</t></si><si><t>Food</t></si>' });
    expect(await read(sheet, `${OFFICE}spreadsheetml.sheet`)).toBe('Rent Food');
    const open = zip({ 'content.xml': '<text:h>Title</text:h><text:p>Body<text:s/>text</text:p>' });
    expect(await read(open, 'application/vnd.oasis.opendocument.text')).toBe('Title Body text');
  });

  it('refuses an archive that unpacks to far too much', async () => {
    const bomb = zip({ 'word/document.xml': Buffer.alloc(80 * 1024 * 1024, 'a') });
    expect(bomb.length).toBeLessThan(200_000);
    expect(await read(bomb, WORD)).toBe('');
  });

  it('leaves a document over 100 MB unread', async () => {
    const file = path.join(dir, 'huge.pdf');
    await writeFile(file, pdf(['Invoice 2041']));
    await truncate(file, 100 * 1024 * 1024 + 1);
    expect(await readDocumentText(file, PDF)).toBe('');
  });

  it('gives up on a document that keeps its reader busy for a minute', async () => {
    const file = path.join(dir, 'slow.txt');
    await writeFile(file, 'some words');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const words = readDocumentText(file, 'text/plain');
      vi.advanceTimersByTime(60_000);
      expect(await words).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads text files in the encodings people use', async () => {
    expect(await read('Un été\r\n\r\nà\tla mer', 'text/plain; charset=utf-8')).toBe(
      'Un été à la mer',
    );
    expect(await read(Buffer.from('caf\xe9', 'latin1'), 'text/plain')).toBe('café');
    expect(await read(Buffer.from('\ufeffnotes', 'utf16le'), 'text/csv')).toBe('notes');
    // PostgreSQL stores no NUL characters.
    expect(await read('a\u0000b', 'text/plain')).toBe('a b');
  });

  it('reads what a web page shows, not its code', async () => {
    const page =
      '<title>Trip</title><style>p{color:red}</style><p>Hel<b>lo</b></p><p>there</p><script>track()</script><!-- hidden -->';
    expect(await read(page, 'text/html')).toBe('Trip Hello there');
  });

  it('reads only the beginning of an endless file', async () => {
    const text = await read('word '.repeat(600_000), 'text/plain');
    expect(text).toHaveLength(500_000);
  });

  it('fails when the file cannot be opened, so it is tried again', async () => {
    await expect(readDocumentText(path.join(dir, 'missing'), PDF)).rejects.toThrow();
    await expect(readDocumentText(path.join(dir, 'missing'), 'text/plain')).rejects.toThrow();
  });

  it('saves the words with the file’s owner', async () => {
    const file_data = path.join(dir, 'saved');
    await writeFile(file_data, 'Hello');
    await saveDocumentText({ id: 3n, user_id: 7n, file_data, mime_type: 'text/plain' });
    expect(db.mediaText.upsert).toHaveBeenCalledWith({
      where: { media_id: 3n },
      create: { media_id: 3n, user_id: 7n, content: 'Hello' },
      update: { content: 'Hello' },
    });
  });
});

it.each([
  ['application/pdf', true],
  ['TEXT/Markdown', true],
  ['application/json', true],
  ['application/zip', false],
  ['video/mp4', false],
  ['constructor', false],
])('knows whether %s has words', (mime, expected) => {
  expect(hasDocumentText(mime)).toBe(expected);
});

describe('older documents', () => {
  beforeEach(() => vi.clearAllMocks());
  it('are queued once, a batch at a time', async () => {
    db.media.findMany.mockResolvedValue([{ id: 1n }, { id: 2n }]);
    expect(await queueDocumentTexts()).toBe(true);
    expect(db.media.findMany.mock.calls[0][0].where).toMatchObject({
      text: null,
      jobs: { none: { kind: 'text' } },
    });
    expect(db.mediaJob.createMany).toHaveBeenCalledWith({
      data: [
        { media_id: 1n, kind: 'text' },
        { media_id: 2n, kind: 'text' },
      ],
      skipDuplicates: true,
    });
    db.media.findMany.mockResolvedValue(
      Array.from({ length: 1000 }, (_, i) => ({ id: BigInt(i) })),
    );
    expect(await queueDocumentTexts()).toBe(false);
    db.mediaJob.createMany.mockClear();
    db.media.findMany.mockResolvedValue([]);
    expect(await queueDocumentTexts()).toBe(true);
    expect(db.mediaJob.createMany).not.toHaveBeenCalled();
  });
});

describe('searching documents', () => {
  beforeEach(() => vi.clearAllMocks());
  it('looks for the words in this person’s documents, and never for one or two letters', async () => {
    db.$queryRaw.mockResolvedValue([{ media_id: 4n }]);
    expect(await documentsContaining(7n, ' blue   boat ')).toEqual([4n]);
    expect(db.$queryRaw.mock.calls[0].slice(1)).toEqual(['%blue boat%', 7n, 5000]);
    await documentsContaining(7n, '100%_\\');
    expect(db.$queryRaw.mock.calls[1][1]).toBe('%100\\%\\_\\\\%');
    db.$queryRaw.mockClear();
    expect(await documentsContaining(7n, 'ab')).toEqual([]);
    expect((await documentMatches(7n, [4n], 'ab')).size).toBe(0);
    expect((await documentMatches(7n, [], 'boat')).size).toBe(0);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('shows whole words around the match, as the document writes it', async () => {
    db.$queryRaw.mockResolvedValue([
      { media_id: 4n, part: 'alf the total of INVOICE 2041 is due in Ma', start: true, end: true },
      { media_id: 5n, part: 'nothing', start: false, end: false },
    ]);
    const matches = await documentMatches(7n, [4n, 5n], 'invoice');
    expect([...matches]).toEqual([
      [4n, { before: '…the total of ', match: 'INVOICE', after: ' 2041 is due in…' }],
    ]);
  });

  it('takes the words literally', () => {
    expect(excerpt('costs (50%) more', '(50%)')).toMatchObject({ match: '(50%)' });
    expect(excerpt('costs 50 more', '5.')).toBeNull();
    // Nothing is left out of a document that fits.
    expect(excerpt('My boat sails', 'boat')).toEqual({
      before: 'My ',
      match: 'boat',
      after: ' sails',
    });
    expect(excerpt('boat', 'boat')).toEqual({ before: '', match: 'boat', after: '' });
  });
});

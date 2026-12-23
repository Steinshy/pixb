// Reads the words of a document. Runs in its own thread, started by documentText.ts, because a
// long PDF takes seconds and anyone can upload a broken file or one that unpacks to gigabytes.
import { open, readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { inflateRawSync } from 'node:zlib';
import { PDFiumLibrary } from '@hyzyla/pdfium';

const { sourcePath, kind, maxLength, stopAfterMs } = workerData;
const deadline = Date.now() + stopAfterMs;
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (text) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
const withoutTags = (markup) => decodeEntities(markup.replace(/<[^>]*>/g, ''));

async function pdfText() {
  const bytes = await readFile(sourcePath);
  const library = await PDFiumLibrary.init();
  let text = '';
  try {
    const document = await library.loadDocument(bytes);
    // A very long one is cut short: what was read by then can still be found.
    for (const page of document.pages()) {
      if (text.length >= maxLength || Date.now() > deadline) break;
      text += `${page.getText()}\n`;
      page.close();
    }
  } catch {
    // Locked, damaged or not a PDF at all: keep what was read.
  }
  return text;
}

async function plainText() {
  const file = await open(sourcePath);
  try {
    // At most four bytes per character.
    const limit = maxLength * 4;
    const { buffer, bytesRead } = await file.read(Buffer.alloc(limit), 0, limit, 0);
    // Only a file cut short here may end in the middle of a character.
    const stream = bytesRead === limit;
    const bytes = buffer.subarray(0, bytesRead);
    const utf16 = { fffe: 'utf-16le', feff: 'utf-16be' }[bytes.subarray(0, 2).toString('hex')];
    const decode = (encoding, fatal) =>
      new TextDecoder(encoding, { fatal }).decode(bytes, { stream });
    if (utf16) return decode(utf16, false);
    try {
      return decode('utf-8', true);
    } catch {
      return decode('windows-1252', false);
    }
  } finally {
    await file.close();
  }
}

const markupText = async () =>
  withoutTags(
    (await plainText())
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(?=\/?(?:p|div|br|li|tr|td|th|h[1-6]|title)\b)/gi, ' <'),
  );

// Office files are ZIP archives of XML. Which parts hold the text, in reading order, and where one
// paragraph or cell ends (letters of one word can be split over several tags, so tags alone aren't
// spaces).
const PARTS = {
  word: {
    name: /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/,
    skip: /<w:(delText|instrText)\b[^>]*>[\s\S]*?<\/w:\1>/g,
    gap: /<\/w:p>|<w:(?:br|tab|cr)\b[^>]*>/g,
  },
  slides: { name: /^ppt\/(?:slides|notesSlides)\/[^/]+\.xml$/, gap: /<\/a:p>|<a:br\b[^>]*>/g },
  sheet: { name: /^xl\/sharedStrings\.xml$/, skip: /<rPh\b[\s\S]*?<\/rPh>/g, gap: /<\/si>/g },
  open: { name: /^content\.xml$/, gap: /<\/text:(?:p|h)>|<text:(?:s|tab|line-break)\b[^>]*>/g },
};

/** The archive's parts whose name matches, unpacked. */
function unpack(zip, wanted) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) return [];
  const parts = [];
  let at = zip.readUInt32LE(end + 16);
  let budget = MAX_UNPACKED_BYTES;
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) break;
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    if (wanted.test(name)) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const bytes = zip.subarray(start, start + packed);
      // The size an archive claims can be a lie; the limit is on what really comes out.
      const data = method === 8 ? inflateRawSync(bytes, { maxOutputLength: budget }) : bytes;
      budget -= data.length;
      parts.push({ name, data });
      if (budget <= 0) break;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return parts.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}
async function officeText({ name, skip, gap }) {
  const zip = await readFile(sourcePath);
  let text = '';
  try {
    for (const { data } of unpack(zip, name)) {
      if (text.length >= maxLength) break;
      const xml = data.toString('utf8');
      text += `${withoutTags((skip ? xml.replace(skip, '') : xml).replace(gap, ' '))}\n`;
    }
  } catch {
    // Damaged, encrypted or unpacking to far too much: keep what was read.
  }
  return text;
}

const text =
  kind === 'pdf'
    ? await pdfText()
    : kind === 'plain'
      ? await plainText()
      : kind === 'markup'
        ? await markupText()
        : await officeText(PARTS[kind]);
parentPort.postMessage(text.slice(0, maxLength * 2));

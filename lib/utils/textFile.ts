import { cutText } from '@/lib/utils/cutText';

const PIECE_BYTES = 64 * 1024;

/** How much of a text file its tile needs. */
export const TEXT_START_BYTES = 1024;
const START_LINES = 16;
const START_LINE_LENGTH = 60;

/** The first lines of a text file, from its first bytes; '' when they hold nothing readable. */
export function firstLines(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): string {
  let text: string;
  try {
    // `stream` leaves out a letter the cut went through instead of calling it broken.
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
  } catch {
    return '';
  }
  if (text.includes('\0')) return '';
  return text
    .trimStart()
    .split(/\r\n?|\n/, START_LINES)
    .map((line) => cutText(line, START_LINE_LENGTH))
    .join('\n')
    .trimEnd();
}

/** Some bytes of a file; null for any answer but those bytes: an error, or the whole file. */
export async function readBytes(
  url: string,
  start: number,
  length: number,
  signal: AbortSignal,
): Promise<{ bytes: ArrayBuffer; last: boolean } | null> {
  const headers = { Range: `bytes=${start}-${start + length - 1}` };
  const response = await fetch(url, { headers, signal });
  if (response.status !== 206) {
    await response.body?.cancel();
    return null;
  }
  const bytes = await response.arrayBuffer();
  const size = Number(response.headers.get('content-range')?.split('/')[1]);
  return { bytes, last: !(start + bytes.byteLength < size) };
}

// masontail: the first piece decides for the whole file, so an older file whose first accent comes
// later shows it as a broken letter. Keep deciding until a piece holds more than ASCII to fix that.
function decoderFor(bytes: ArrayBuffer, last: boolean): TextDecoder {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: !last });
    return new TextDecoder('utf-8');
  } catch {
    // Older Windows files.
    return new TextDecoder('windows-1252');
  }
}

/**
 * Reads a text file piece by piece, each ending with a whole line unless the line is longer than a
 * piece. A call that throws can be repeated: it reads the same piece again.
 */
export function textFileReader(url: string, signal: AbortSignal) {
  let position = 0;
  let unfinishedLine = '';
  let decoder: TextDecoder | undefined;
  return async (): Promise<{ text: string; last: boolean }> => {
    const piece = await readBytes(url, position, PIECE_BYTES, signal);
    if (!piece) throw new Error('This part of the file could not be read');
    const { bytes, last } = piece;
    decoder ??= decoderFor(bytes, last);
    // `stream` keeps a letter the cut went through for the next piece.
    const text = unfinishedLine + decoder.decode(bytes, { stream: !last });
    if (position === 0 && text.includes('\0')) throw new Error('This file is not text');
    position += bytes.byteLength;
    const end = last ? text.length : text.lastIndexOf('\n') + 1 || text.length;
    unfinishedLine = text.slice(end);
    return { text: text.slice(0, end).replace(/\r\n?/g, '\n'), last };
  };
}

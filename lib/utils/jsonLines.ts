import { closesSection, opensSection, wholeLines } from './jsonSections';

const INDENT = '  ';
// Deeper levels stay in line with this one, so there is always room for their words.
const MAX_INDENTS = 20;

/** Where a piece can end without cutting through a section that only just started. */
function pieceEnd(lines: string): number {
  const open: number[] = [];
  let start = 0;
  for (const line of wholeLines(lines)) {
    if (closesSection(line)) open.pop();
    if (opensSection(line)) open.push(start);
    start += line.length;
  }
  const justStarted = open.find((opening) => opening > lines.length / 2);
  return justStarted ?? (lines.lastIndexOf('\n') + 1 || lines.length);
}

/**
 * The lines of a JSON file, piece by piece. JSON saved on one line is spread over indented lines.
 * Only the space between words changes: a parser would round long numbers.
 */
export function jsonLines() {
  let spread: boolean | undefined;
  let depth = 0;
  let inText = false;
  let escaped = false;
  let justOpened = false;
  let unfinished = '';
  const newLine = () => `\n${INDENT.repeat(Math.min(depth, MAX_INDENTS))}`;
  const spreadOut = (text: string): string => {
    let lines = '';
    for (const letter of text) {
      if (inText) {
        lines += letter;
        if (escaped) escaped = false;
        else if (letter === '\\') escaped = true;
        else if (letter === '"') inText = false;
        continue;
      }
      if (/\s/.test(letter)) continue;
      if (letter === '}' || letter === ']') {
        depth = Math.max(0, depth - 1);
        // An empty list or object stays closed: [] or {}.
        lines += justOpened ? letter : newLine() + letter;
        justOpened = false;
        continue;
      }
      if (justOpened) lines += newLine();
      justOpened = letter === '{' || letter === '[';
      if (justOpened) depth += 1;
      inText = letter === '"';
      lines += letter;
      if (letter === ',') lines += newLine();
      else if (letter === ':') lines += ' ';
    }
    return lines;
  };
  return (text: string, last: boolean): string => {
    spread ??= /^\s*[[{]/.test(text) && !text.trim().includes('\n');
    const lines = unfinished + (spread ? spreadOut(text) : text);
    const end = last ? lines.length : pieceEnd(lines);
    unfinished = lines.slice(end);
    return lines.slice(0, end);
  };
}

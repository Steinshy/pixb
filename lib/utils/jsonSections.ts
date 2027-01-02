/** Lines of JSON, or a list or object that can be folded below the line that opens it. */
export type JsonPart = string | { opening: string; inside: JsonPart[] };

// Anything deeper is still shown, without folding on its own.
const MAX_DEPTH = 20;

/** The lines of a text, each with its line break. */
export const wholeLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+/g) ?? [];
export const opensSection = (line: string) => /[{[]\s*$/.test(line);
export const closesSection = (line: string) => /^\s*[}\]]/.test(line);

/** Finds the sections that open and close within `text`; every line stays, in the same order. */
export function jsonSections(text: string): JsonPart[] {
  const open: { opening: string; inside: JsonPart[] }[] = [{ opening: '', inside: [] }];
  let tooDeep = 0;
  const add = (...parts: JsonPart[]) => {
    const { inside } = open.at(-1)!;
    for (const part of parts) {
      const before = inside.at(-1);
      if (typeof part === 'string' && typeof before === 'string')
        inside[inside.length - 1] = before + part;
      else inside.push(part);
    }
  };
  for (const line of wholeLines(text)) {
    if (closesSection(line)) {
      if (tooDeep > 0) tooDeep -= 1;
      else if (open.length > 1) add(open.pop()!);
    }
    if (!opensSection(line)) add(line);
    else if (open.length <= MAX_DEPTH) open.push({ opening: line, inside: [] });
    else {
      tooDeep += 1;
      add(line);
    }
  }
  // Their end is not in this text.
  while (open.length > 1) {
    const { opening, inside } = open.pop()!;
    add(opening, ...inside);
  }
  return open[0].inside;
}

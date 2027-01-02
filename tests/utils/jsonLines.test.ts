import { expect, it } from 'vitest';
import { jsonLines } from '@/lib/utils/jsonLines';

/** The lines made from `text` when it arrives `size` letters at a time. */
function spread(text: string, size = text.length) {
  const withLines = jsonLines();
  const pieces: string[] = [];
  for (let start = 0; start < text.length; start += size)
    pieces.push(withLines(text.slice(start, start + size), start + size >= text.length));
  return pieces;
}

const value = {
  name: 'A "quoted", {odd}: [name] \\',
  empty: [{}, [], ''],
  list: [1, -2.5, true, null],
  deep: { deeper: { deepest: 'é' } },
};

it('spreads JSON saved on one line, as JSON.stringify would', () => {
  expect(spread(JSON.stringify(value)).join('')).toBe(JSON.stringify(value, null, 2));
});

it('gives the same lines wherever the pieces are cut', () => {
  // The first piece has to hold the start of the file, as it always does.
  for (const size of [2, 7, 30])
    expect(spread(JSON.stringify(value), size).join('')).toBe(JSON.stringify(value, null, 2));
});

it('ends a piece with a whole line, and lets a very long value through', () => {
  const [first, second] = spread('{"a":1,"b":22}', 11);
  expect(first).toBe('{\n  "a": 1,\n');
  expect(second).toBe('  "b": 22\n}');
  const long = `["${'x'.repeat(50)}"]`;
  expect(spread(long, 20).join('')).toBe(`[\n  "${'x'.repeat(50)}"\n]`);
});

it('keeps numbers exactly as they were saved', () => {
  expect(spread('[9007199254740993,1E400,0.10]').join('')).toBe(
    '[\n  9007199254740993,\n  1E400,\n  0.10\n]',
  );
});

it.each(['{ "a": [1, 2] }\n{ "b": 2 }', '{\n\t"a": [1, 2]\n}', '"just words"', 'not json at all'])(
  'leaves %j as it is',
  (text) => {
    expect(spread(text)).toEqual([text]);
  },
);

it('stops indenting where the words would run out of room', () => {
  const lines = spread('['.repeat(60) + ']'.repeat(60))
    .join('')
    .split('\n');
  expect(Math.max(...lines.map((line) => line.search(/\S/)))).toBe(40);
});

it('survives brackets that close too often', () => {
  expect(spread('[1]]}').join('')).toBe('[\n  1\n]\n]\n}');
});

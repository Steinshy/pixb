import { expect, it } from 'vitest';
import { jsonLines } from '@/lib/utils/jsonLines';
import { jsonSections, type JsonPart } from '@/lib/utils/jsonSections';

const linesOf = (parts: JsonPart[]): string =>
  parts
    .map((part) => (typeof part === 'string' ? part : part.opening + linesOf(part.inside)))
    .join('');
const depthOf = (parts: JsonPart[]): number =>
  Math.max(0, ...parts.map((part) => (typeof part === 'string' ? 0 : 1 + depthOf(part.inside))));

it('finds the lists and objects, and leaves their closing lines outside', () => {
  const text = '{\n  "a": [\n    1\n  ],\n  "b": {},\n  "c": "x ["\n}';
  expect(jsonSections(text)).toEqual([
    {
      opening: '{\n',
      inside: [{ opening: '  "a": [\n', inside: ['    1\n'] }, '  ],\n  "b": {},\n  "c": "x ["\n'],
    },
    '}',
  ]);
});

it('handles a line that closes one section and opens the next', () => {
  expect(jsonSections('[{\n1\n}, {\n2\n}]')).toEqual([
    { opening: '[{\n', inside: ['1\n'] },
    { opening: '}, {\n', inside: ['2\n'] },
    '}]',
  ]);
});

it('keeps every line of a part of a file, whose sections open or close elsewhere', () => {
  const text = '  1\n],\n"b": {\n"c": [\n2\n],\n"d": {\n3\n';
  const parts = jsonSections(text);
  expect(linesOf(parts)).toBe(text);
  expect(parts).toContainEqual({ opening: '"c": [\n', inside: ['2\n'] });
});

it('stops folding, never showing, what is nested very deep', () => {
  const text = `${'[\n'.repeat(500)}1\n${']\n'.repeat(500)}`;
  const parts = jsonSections(text);
  expect(linesOf(parts)).toBe(text);
  expect(depthOf(parts)).toBe(20);
});

it('cuts a long file between its records, so each can be folded', () => {
  const records = Array.from({ length: 400 }, (_, id) => ({ id, tags: ['a', 'b'] }));
  const text = JSON.stringify({ records }, null, 2);
  const withLines = jsonLines();
  const pieces: string[] = [];
  for (let start = 0; start < text.length; start += 5000)
    pieces.push(withLines(text.slice(start, start + 5000), start + 5000 >= text.length));
  expect(pieces.join('')).toBe(text);
  for (const piece of pieces.slice(1)) expect(piece).toMatch(/^ {4}\{\n {6}"id"/);
});

import { expect, it } from 'vitest';
import type { Token } from 'marked';
import { markdownBlocks } from '@/lib/utils/markdownBlocks';

const shown = (blocks: Token[]) => blocks.filter((block) => block.type !== 'space');
const types = (blocks: Token[]) => shown(blocks).map((block) => block.type);

it('waits with the last block of a piece, which may go on in the next', () => {
  const read = markdownBlocks();
  const first = read('# Title\n\nText\n\n- one\n', false);
  expect(types(first)).toEqual(['heading', 'paragraph']);
  const second = read('- two\n\nEnd\n', true);
  expect(types(second)).toEqual(['list', 'paragraph']);
  expect(shown(second)[0]).toMatchObject({ items: [{ text: 'one' }, { text: 'two' }] });
});

it('shows nothing of a block until it is whole, unless it is very long', () => {
  const read = markdownBlocks();
  expect(read('```\nstart\n', false)).toEqual([]);
  expect(read('end\n```\n', true)).toMatchObject([{ type: 'code', text: 'start\nend' }]);
  const long = markdownBlocks();
  expect(types(long(`\`\`\`\n${'line\n'.repeat(60_000)}`, false))).toEqual(['code']);
  expect(types(long('after\n', true))).toEqual(['paragraph']);
});

it('remembers the link addresses an earlier piece listed', () => {
  const read = markdownBlocks();
  read('[docs]: https://example.com\n\nText\n', false);
  const [block] = shown(read('\nSee [docs].\n', true)).slice(-1);
  expect(JSON.stringify(block)).toContain('"href":"https://example.com"');
});

it('shows the facts above a text as they are, and only at its start', () => {
  const facts = '---\ntitle: Notes\ndraft: false\n---\n';
  const read = markdownBlocks();
  expect(shown(read(`${facts}\n# Title\n`, true))).toMatchObject([
    { type: 'code', text: 'title: Notes\ndraft: false' },
    { type: 'heading' },
  ]);
  expect(types(markdownBlocks()('---\n\nA line first\n', true))).toEqual(['hr', 'paragraph']);
});

it('gives a note its title', () => {
  const [note, quote] = shown(
    markdownBlocks()('> [!WARNING]\n> Hot\n\ntext\n\n> Plain\n', true),
  ).filter((block) => block.type === 'blockquote') as { tokens: Token[] }[];
  expect(shown(note.tokens)).toMatchObject([
    { tokens: [{ type: 'strong', text: 'Warning' }] },
    { text: 'Hot' },
  ]);
  expect(shown(quote.tokens)).toMatchObject([{ text: 'Plain' }]);
});

it('reads an empty piece', () => {
  expect(markdownBlocks()('', false)).toEqual([]);
});

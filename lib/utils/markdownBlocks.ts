import { Lexer, type Token } from 'marked';

// A longer table, list or piece of code is shown in parts.
const MAX_UNFINISHED = 256 * 1024;

/** The facts some tools keep above the text (`---` lines around them), shown as they are. */
const withFacts = (text: string) =>
  text.replace(/^---\n(?=[^\n]*:)([\s\S]*?\n)---[ \t]*(?:\n|$)/, '~~~~~~~~\n$1~~~~~~~~\n');

/** GitHub's notes: a quote that starts with a word such as [!NOTE] gets that word as its title. */
function titleNote(block: Token): void {
  if (block.type !== 'blockquote') return;
  const note = /^\[!([A-Z])([A-Z]+)\][ \t]*(?:\n|$)/.exec(block.text);
  if (!note) return;
  const title = `**${note[1]}${note[2].toLowerCase()}**`;
  block.tokens = new Lexer().lex(`${title}\n\n${block.text.slice(note[0].length)}`);
}

/**
 * Reads Markdown piece by piece into its headings, paragraphs, lists and so on. The last one of a
 * piece may go on in the next, so it waits for it.
 */
export function markdownBlocks() {
  // masontail: a link whose address is listed at the end of a long file works once that end is
  // read. Reading the whole file first would fix it.
  const addresses = {};
  let unfinished: string | undefined;
  return (text: string, last: boolean): Token[] => {
    const source = unfinished === undefined ? withFacts(text) : unfinished + text;
    const lexer = new Lexer();
    lexer.tokens.links = addresses;
    const blocks: Token[] = [...lexer.lex(source)];
    unfinished = '';
    if (!last) {
      const end = blocks.map((block) => block.type !== 'space').lastIndexOf(true);
      const waiting = blocks.slice(Math.max(end, 0)).map((block) => block.raw);
      if (waiting.join('').length < MAX_UNFINISHED) {
        unfinished = waiting.join('');
        blocks.length = Math.max(end, 0);
      }
    }
    blocks.forEach(titleNote);
    return blocks;
  };
}

import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { Image as ImageIcon, Square, SquareCheck } from 'lucide-react';
import type { MarkedToken, Token, Tokens } from 'marked';
import { htmlWords, letters, safeAddress } from '@/lib/utils/markdownWords';
import { CodeColors, type CodeLanguage } from '../CodeColors';

const LANGUAGES = new Map<string | undefined, CodeLanguage>([
  ['json', 'json'],
  ['xml', 'xml'],
  ['html', 'xml'],
  ['svg', 'xml'],
]);

function Code({ code }: { code: Tokens.Code }) {
  const language = LANGUAGES.get(code.lang?.split(' ')[0].toLowerCase());
  return (
    <pre>
      <code>{language ? <CodeColors language={language}>{code.text}</CodeColors> : code.text}</code>
    </pre>
  );
}

function Table({ table }: { table: Tokens.Table }) {
  const cells = (row: Tokens.TableCell[]) =>
    row.map((cell, index) => {
      const Cell = cell.header ? 'th' : 'td';
      return (
        <Cell key={index} data-align={cell.align ?? undefined}>
          <Parts tokens={cell.tokens} />
        </Cell>
      );
    });
  return (
    <div className="markdown-table">
      <table>
        <thead>
          <tr>{cells(table.header)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={index}>{cells(row)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function List({ list }: { list: Tokens.List }) {
  const items = list.items.map((item, index) => (
    <li key={index} data-task={item.task || undefined}>
      <Parts tokens={item.tokens} />
    </li>
  ));
  return list.ordered ? <ol start={Number(list.start)}>{items}</ol> : <ul>{items}</ul>;
}

function Task({ done }: { done: boolean }) {
  const t = useTranslations('shelf');
  const Icon = done ? SquareCheck : Square;
  return <Icon size={16} role="img" aria-label={t(done ? 'taskDone' : 'taskOpen')} />;
}

/** A link, or only its words when it leads nowhere a browser should go, or is inside another. */
function Link({
  href,
  inLink,
  children,
}: {
  href: string;
  inLink: boolean;
  children: React.ReactNode;
}) {
  const address = inLink ? null : safeAddress(href);
  if (!address) return children;
  return (
    <a href={address} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function Part({ part, inLink }: { part: MarkedToken; inLink: boolean }) {
  const inside = 'tokens' in part && part.tokens && <Parts tokens={part.tokens} inLink={inLink} />;
  switch (part.type) {
    case 'heading': {
      // The file's name above is the page's own heading.
      const Heading = `h${Math.min(part.depth + 2, 6)}` as 'h3' | 'h4' | 'h5' | 'h6';
      return <Heading data-level={part.depth}>{inside}</Heading>;
    }
    case 'paragraph':
      return <p>{inside}</p>;
    case 'blockquote':
      return <blockquote>{inside}</blockquote>;
    case 'list':
      return <List list={part} />;
    case 'table':
      return <Table table={part} />;
    case 'code':
      return <Code code={part} />;
    case 'hr':
      return <hr />;
    case 'strong':
      return <strong>{inside}</strong>;
    case 'em':
      return <em>{inside}</em>;
    case 'del':
      return <del>{inside}</del>;
    case 'codespan':
      return <code>{part.text}</code>;
    case 'br':
      return <br />;
    case 'checkbox':
      return <Task done={part.checked} />;
    case 'link':
      return (
        <Link href={part.href} inLink={inLink}>
          <Parts tokens={part.tokens} inLink />
        </Link>
      );
    case 'image':
      // Named, not loaded: a picture from elsewhere would tell its server who reads this file.
      return (
        <Link href={part.href} inLink={inLink}>
          <ImageIcon size={14} aria-hidden="true" /> {letters(part.text || part.href)}
        </Link>
      );
    case 'html': {
      if (!part.block) return /^<br\b/i.test(part.text) ? <br /> : null;
      const words = htmlWords(part.text);
      return words && <p>{words}</p>;
    }
    case 'escape':
      return part.text;
    case 'text':
      return inside || letters(part.text);
    default:
      return null;
  }
}

function Parts({ tokens, inLink = false }: { tokens: Token[]; inLink?: boolean }) {
  return tokens.map((token, index) => (
    <Part key={index} part={token as MarkedToken} inLink={inLink} />
  ));
}

/** Markdown as a page to read. Built from elements, never from HTML, so a file can't run code. */
export const MarkdownText = memo(function MarkdownText({ blocks }: { blocks: Token[] }) {
  return (
    <div className="markdown">
      <Parts tokens={blocks} />
    </div>
  );
});

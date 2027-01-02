import { memo } from 'react';

const WORDS = {
  json: /(?<key>"[^"\\\n]*(?:\\.[^"\\\n]*)*"(?=\s*:))|(?<text>"[^"\\\n]*(?:\\.[^"\\\n]*)*")|(?<literal>-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(?<flag>\b(?:true|false)\b)|(?<quiet>\bnull\b)/g,
  // Each part starts at a sign of its own, so a very long word is never searched twice.
  xml: /(?<quiet><!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<![A-Z][^>]*(?:>|$))|(?<key><\/?[^\s<>/=!?]+|\/?>)|(?<literal>(?<=\s)[^\s<>"'/=]+(?=\s*=\s*["']))|(?<text>(?<==)(?:"[^"<]*"|'[^'<]*'))/gi,
  shell: /(?<command>^curl)|(?<text>"[^"]*")|(?<quiet>-[A-Z]\b|\\$)/gm,
};
export type CodeLanguage = keyof typeof WORDS;

/** Code in the colors of the docs. Remembered, because a long file is thousands of words. */
export const CodeColors = memo(function CodeColors({
  language,
  children,
}: {
  language: CodeLanguage;
  children: string;
}) {
  const parts = [];
  let end = 0;
  for (const match of children.matchAll(WORDS[language])) {
    const [kind] = Object.entries(match.groups!).find(([, word]) => word)!;
    parts.push(
      children.slice(end, match.index),
      <span key={match.index} className={`code-${kind}`}>
        {match[0]}
      </span>,
    );
    end = match.index + match[0].length;
  }
  return (
    <>
      {parts}
      {children.slice(end)}
    </>
  );
});

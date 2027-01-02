import { memo } from 'react';

// A match ends with its word: what comes before it stays plain.
const WORDS = {
  json: /(?<key>"[^"\\\n]*(?:\\.[^"\\\n]*)*"(?=\s*:))|(?<text>"[^"\\\n]*(?:\\.[^"\\\n]*)*")|(?<literal>-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(?<flag>\b(?:true|false)\b)|(?<quiet>\bnull\b)/g,
  // Each part starts at a sign of its own, so a very long word is never searched twice.
  xml: /(?<quiet><!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<![A-Z][^>]*(?:>|$))|(?<key><\/?[^\s<>/=!?]+|\/?>)|\s(?<literal>[^\s<>"'/=]+)(?=\s*=\s*["'])|=(?<text>"[^"<]*"|'[^'<]*')/gi,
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
    const [kind, word] = Object.entries(match.groups!).find(([, found]) => found)!;
    const wordEnd = match.index + match[0].length;
    parts.push(
      children.slice(end, wordEnd - word.length),
      <span key={match.index} className={`code-${kind}`}>
        {word}
      </span>,
    );
    end = wordEnd;
  }
  return (
    <>
      {parts}
      {children.slice(end)}
    </>
  );
});

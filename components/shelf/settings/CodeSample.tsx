const WORDS = {
  json: /(?<key>"[^"]*"(?=:))|(?<text>"[^"]*")|(?<literal>\b(?:true|false|null)\b)/g,
  shell: /(?<command>^curl)|(?<text>"[^"]*")|(?<quiet>-[A-Z]\b|\\$)/gm,
};

/** An example to read and copy, in the colors of the docs. */
export function CodeSample({
  language,
  children,
}: {
  language: keyof typeof WORDS;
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
    <pre className="settings-uploader-code">
      <code>
        {parts}
        {children.slice(end)}
      </code>
    </pre>
  );
}

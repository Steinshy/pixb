import { CodeColors, type CodeLanguage } from '../CodeColors';

/** An example to read and copy, in the colors of the docs. */
export function CodeSample({ language, children }: { language: CodeLanguage; children: string }) {
  return (
    <pre className="settings-uploader-code">
      <code>
        <CodeColors language={language}>{children}</CodeColors>
      </code>
    </pre>
  );
}

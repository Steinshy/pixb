// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CodeSample } from '@/components/shelf/settings/CodeSample';

afterEach(cleanup);
const words = (root: HTMLElement) =>
  [...root.querySelectorAll('span')].map((word) => [word.className, word.textContent]);

it('colors JSON without changing what is copied', () => {
  const text = JSON.stringify({ name: 'null: a', shared: true, share: null }, null, 2);
  const { container } = render(<CodeSample language="json">{text}</CodeSample>);
  expect(container.querySelector('code')).toHaveTextContent(text, { normalizeWhitespace: false });
  expect(words(container)).toEqual([
    ['code-key', '"name"'],
    ['code-text', '"null: a"'],
    ['code-key', '"shared"'],
    ['code-literal', 'true'],
    ['code-key', '"share"'],
    ['code-literal', 'null'],
  ]);
});
it('colors a command over several lines', () => {
  const text = 'curl "$URL/a-B" \\\n  -F "share=true"';
  const { container } = render(<CodeSample language="shell">{text}</CodeSample>);
  expect(container.querySelector('code')?.textContent).toBe(text);
  expect(words(container)).toEqual([
    ['code-command', 'curl'],
    ['code-text', '"$URL/a-B"'],
    ['code-quiet', '\\'],
    ['code-quiet', '-F'],
    ['code-text', '"share=true"'],
  ]);
});

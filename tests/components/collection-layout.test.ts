import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('lets the buttons of a collection drop below the filters instead of past the edge', () => {
  // Windows checkouts have other line endings.
  const css = readFileSync('styles/library.css', 'utf8').replaceAll('\r\n', '\n');
  const start = css.indexOf('\n.library-heading:has(> .collection-tools) {');
  expect(start).toBeGreaterThan(-1);
  expect(css.slice(start, css.indexOf('}', start))).toContain('flex-wrap: wrap');
});

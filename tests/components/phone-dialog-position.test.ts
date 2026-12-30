import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('resets the desktop offset of a phone dialog in a way the build keeps', () => {
  const css = readFileSync('styles/mobile-viewer.css', 'utf8');
  const start = css.indexOf('\n  .pixb-modal-content[data-mobile-presentation] {');
  expect(start).toBeGreaterThan(-1);
  const rule = css.slice(start, css.indexOf('}', start));
  expect(rule).toMatch(/\n\s*translate: none;/);
  // Minifying `translate: none; transform: none` leaves only the second one.
  expect(rule).not.toMatch(/\n\s*transform:/);
});

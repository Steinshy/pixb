import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Windows checkouts have other line endings.
const css = readFileSync('styles/library.css', 'utf8').replaceAll('\r\n', '\n');
const rule = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
};

describe('settings form layout', () => {
  it('draws dividers between settings, and above a save button only when it saves several', () => {
    expect(rule('.settings-profile-form .settings-form-actions')).not.toContain('border');
    expect(rule('.settings-instance-row')).not.toContain('border-bottom');
    expect(rule('.settings-instance-row + .settings-instance-row')).toContain('border-top');
    expect(rule('.settings-instance-row:has(+ .button)')).toContain('border-bottom');
  });

  it('keeps a delete icon red, which the look of an icon button would undo when it came later', () => {
    const shelf = readFileSync('styles/shelf.css', 'utf8');
    expect(shelf.indexOf('\n.danger-button {')).toBeGreaterThan(shelf.indexOf('\n.icon-button {'));
  });

  it('gives the button that ends a session the size of the current session badge', () => {
    const size = rule('.settings-badge,\n.settings-session-card > .button');
    expect(size).toContain('min-height: 0');
    expect(size).toContain('padding: 5px 8px');
    expect(css.indexOf(size)).toBeGreaterThan(css.indexOf('\n.settings-panel .button,'));
  });

  it('gives the password tick slot a real width, which Firefox needs to fit each label', () => {
    const mark = rule('.password-rule-mark');
    expect(mark).toMatch(/\n\s*width: 13px/);
    expect(mark).toContain('flex-shrink: 0');
  });

  it('keeps the password rules readable, and tight enough for one line in a dialog', () => {
    const rules = rule('.password-rules');
    expect(rules).toContain('gap: 4px 8px');
    expect(rules).toContain('font-size: var(--text-small)');
  });
});

it('limits the class scan to the app, or edits to imported styles stop showing up', () => {
  const index = readFileSync('styles/index.css', 'utf8');
  expect(index).toContain("@import 'tailwindcss' source(none);");
  for (const folder of ['app', 'components', 'lib'])
    expect(index).toContain(`@source '../${folder}/**/*.{ts,tsx}';`);
});

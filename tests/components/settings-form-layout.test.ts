import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/library.css', 'utf8');
const rule = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
};

describe('settings form layout', () => {
  it('draws dividers between settings, never above the save button', () => {
    expect(rule('.settings-profile-form .settings-form-actions')).not.toContain('border');
    expect(rule('.settings-instance-row')).not.toContain('border-bottom');
    expect(rule('.settings-instance-row + .settings-instance-row')).toContain('border-top');
  });

  it('gives the password tick slot a real width, which Firefox needs to fit each label', () => {
    const mark = rule('.password-rule-mark');
    expect(mark).toMatch(/\n\s*width: 13px/);
    expect(mark).toContain('flex-shrink: 0');
  });

  it('keeps the password rules tight enough for one line on the narrow sign-up form', () => {
    const rules = rule('.password-rules');
    expect(rules).toContain('gap: 4px 8px');
    expect(rules).toContain('font-size: var(--text-caption)');
  });
});

it('limits the class scan to the app, or edits to imported styles stop showing up', () => {
  const index = readFileSync('styles/index.css', 'utf8');
  expect(index).toContain("@import 'tailwindcss' source(none);");
  for (const folder of ['app', 'components', 'lib'])
    expect(index).toContain(`@source '../${folder}/**/*.{ts,tsx}';`);
});

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { EMAIL_COLORS, emailLayout } from '@/lib/server/emailLayout';

const [light, dark] = readFileSync('styles/palette.css', 'utf8').split(
  ":root[data-theme='dark'] {",
);

it.each([
  ['light', EMAIL_COLORS.light, light],
  ['dark', EMAIL_COLORS.dark, dark],
])('uses the %s colors of the app', (_theme, colors, palette) => {
  for (const [name, color] of Object.entries(colors)) {
    const variable = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    expect(palette).toContain(`--${variable}: ${color};`);
  }
});

it('leaves out the button and the small print when there is none', () => {
  const { html, text } = emailLayout({ locale: 'en', title: 'Your mail settings work' });
  expect(html).not.toContain('<a ');
  expect(html).not.toContain('<p');
  expect(text).toBe('Your mail settings work');
});

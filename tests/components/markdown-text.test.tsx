// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { MarkdownText } from '@/components/shelf/viewer/MarkdownText';
import { markdownBlocks } from '@/lib/utils/markdownBlocks';

afterEach(cleanup);
const show = (text: string) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <MarkdownText blocks={markdownBlocks()(text, true)} />
    </NextIntlClientProvider>,
  ).container;

it('shows headings, words and lists', () => {
  const page = show(
    '# One\n\n###### Six\n\n**bold** *soft* ~~gone~~ `a < b` \\*star\\* &copy;\\\nnext\n\n3. three\n4. four\n\n- dot\n\n---\n\n> said\n',
  );
  expect(screen.getByRole('heading', { name: 'One', level: 3 })).toHaveAttribute('data-level', '1');
  expect(screen.getByRole('heading', { name: 'Six', level: 6 })).toBeInTheDocument();
  expect(page.querySelector('p')?.innerHTML).toBe(
    '<strong>bold</strong> <em>soft</em> <del>gone</del> <code>a &lt; b</code> *star* ©<br>next',
  );
  expect(page.querySelector('ol')).toHaveAttribute('start', '3');
  expect(page.querySelector('ul')).toHaveTextContent('dot');
  expect(page.querySelector('hr')).toBeInTheDocument();
  expect(page.querySelector('blockquote')).toHaveTextContent('said');
});

it('says which tasks are done', () => {
  show('- [x] Write\n- [ ] Check\n');
  const [write, check] = screen.getAllByRole('listitem');
  expect(within(write).getByRole('img', { name: 'Done' })).toBeInTheDocument();
  expect(within(check).getByRole('img', { name: 'To do' })).toBeInTheDocument();
});

it('shows tables with their alignment', () => {
  show('| Name | Score |\n| --- | ---: |\n| Ada | **10** |\n');
  expect(screen.getByRole('columnheader', { name: 'Score' })).toHaveAttribute(
    'data-align',
    'right',
  );
  expect(screen.getByRole('cell', { name: 'Ada' })).not.toHaveAttribute('data-align');
  expect(screen.getByRole('cell', { name: '10' })).toBeInTheDocument();
});

it('colors the code it knows and leaves the rest plain', () => {
  const page = show(
    '```json\n{"a": 1}\n```\n\n```html\n<b>x</b>\n```\n\n```constructor\nx\n```\n\n    plain\n',
  );
  const [json, html, other, plain] = page.querySelectorAll('pre');
  expect(json.querySelector('.code-key')).toHaveTextContent('"a"');
  expect(html.querySelector('.code-key')).toHaveTextContent('<b');
  expect(other.querySelector('span')).not.toBeInTheDocument();
  expect(plain).toHaveTextContent('plain');
});

it('opens web and mail links elsewhere, and keeps only the words of any other', () => {
  show(
    '[web](https://example.com/?a=1&amp;b=2) <me@example.com> [bad](javascript:alert(1)) [worse](data:text/html,x) [file](./other.md)\n',
  );
  const links = screen.getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'https://example.com/?a=1&b=2',
    'mailto:me@example.com',
  ]);
  expect(links[0]).toHaveAttribute('target', '_blank');
  expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByText(/bad.*worse.*file/)).toBeInTheDocument();
});

it('names pictures without loading them', () => {
  const page = show(
    '![A cat](https://example.com/cat.png) ![](dog.png) [![Badge](https://e.com/b.svg)](https://example.com/ci)\n',
  );
  expect(page.querySelector('img')).not.toBeInTheDocument();
  expect(page).toHaveTextContent('A cat dog.png Badge');
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    'https://example.com/cat.png',
    'https://example.com/ci',
  ]);
});

it('keeps the words of HTML and nothing that could run', () => {
  const page = show(
    '<!-- hidden -->\n\n<p align="center"><img src="https://e.com/x.png" onerror="alert(1)">Hi &amp; you</p>\n\n<script>alert(1)</script>\n\nH<sub>2</sub>O<br>next\n',
  );
  expect(page.querySelector('img, script, sub')).not.toBeInTheDocument();
  expect([...page.querySelectorAll('p')].map((line) => line.innerHTML)).toEqual([
    'Hi &amp; you',
    'H2O<br>next',
  ]);
});

// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { SiteFooter } from '@/components/shelf/SiteFooter';

afterEach(cleanup);

it('offers the project and documentation links with icons in a labelled group', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SiteFooter />
    </NextIntlClientProvider>,
  );

  const links = screen.getByRole('navigation', { name: 'Project links' });
  const github = screen.getByRole('link', { name: 'Star on GitHub' });
  const docs = screen.getByRole('link', { name: 'Docs' });

  expect(links).toContainElement(github);
  expect(links).toContainElement(docs);
  expect(github).toHaveAttribute('href', 'https://github.com/Vulptik/pixb');
  expect(docs).toHaveAttribute('href', 'https://vulptik.github.io/pixb/docs/');
  expect(github).toHaveAttribute('target', '_blank');
  expect(docs).toHaveAttribute('target', '_blank');
  expect(github.querySelector('svg')).toBeInTheDocument();
  expect(docs.querySelector('svg')).toBeInTheDocument();
});

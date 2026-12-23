// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { SharedFooter } from '@/components/shelf/SharedFooter';
import { SiteFooter } from '@/components/shelf/SiteFooter';

afterEach(cleanup);

it('offers the project and documentation links with icons in a labelled group', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SiteFooter />
    </NextIntlClientProvider>,
  );

  const links = screen.getByRole('navigation', { name: 'Project links' });
  const github = screen.getByRole('link', { name: 'GitHub' });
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

it('links the running version to its release notes, only when it is given', () => {
  const show = (version?: string) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <SiteFooter version={version} />
      </NextIntlClientProvider>,
    );
  show('1.4.0');
  expect(screen.getByRole('link', { name: /What’s new in PixB 1\.4\.0/ })).toHaveAttribute(
    'href',
    'https://github.com/Vulptik/pixb/releases/tag/v1.4.0',
  );
  expect(screen.queryByText(/©/)).not.toBeInTheDocument();
  cleanup();
  show();
  expect(screen.queryByText(/PixB \d+\.\d+\.\d+/)).not.toBeInTheDocument();
  expect(screen.getByText(/© \d{4} PixB/)).toBeInTheDocument();
});

it('tells visitors of a shared link where it comes from, and nothing about the server', () => {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SharedFooter />
    </NextIntlClientProvider>,
  );
  const footer = screen.getByRole('contentinfo');
  expect(footer).toHaveTextContent(/^Shared with PixB$/);
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'PixB' })).toHaveAttribute(
    'href',
    'https://vulptik.github.io/pixb/',
  );
});

// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/components/shelf/AppearanceControls', () => ({
  ThemeToggle: () => <button type="button">Theme</button>,
}));
vi.mock('@/components/shelf/LanguageControls', () => ({
  LanguageMenu: () => <button type="button">Language</button>,
}));
vi.mock('@/components/shelf/Brand', () => ({ Brand: () => <span>Brand</span> }));
vi.mock('@/components/shelf/SiteFooter', () => ({ SiteFooter: () => <footer>Footer</footer> }));
vi.mock('@/components/shelf/AmbientBackground', () => ({ AmbientBackground: () => null }));

import { AuthShell } from '@/components/shelf/AuthShell';

it('frames sign-in content with a home link, appearance controls and the footer', () => {
  render(
    <AuthShell>
      <p>Sign in form</p>
    </AuthShell>,
  );

  expect(screen.getByRole('link', { name: 'PixB' })).toHaveAttribute('href', '/');
  expect(screen.getByRole('button', { name: 'Language' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
  expect(screen.getByRole('main')).toHaveTextContent('Sign in form');
  expect(screen.getByRole('contentinfo')).toHaveTextContent('Footer');
});

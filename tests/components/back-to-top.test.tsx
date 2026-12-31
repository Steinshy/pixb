// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BackToTop } from '@/components/shelf/BackToTop';
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const scrollTo = vi.fn();
const scrollPage = (y: number) =>
  act(() => {
    vi.stubGlobal('scrollY', y);
    window.dispatchEvent(new Event('scroll'));
  });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  scrollTo.mockClear();
});

it('shows more than a screen down, goes back to the top and hands focus on', async () => {
  vi.stubGlobal('scrollTo', scrollTo);
  render(
    <>
      <a href="#library" className="topbar-brand">
        PixB
      </a>
      <BackToTop />
    </>,
  );
  scrollPage(window.innerHeight);
  expect(screen.queryByRole('button')).toBeNull();

  scrollPage(window.innerHeight + 1);
  const button = screen.getByRole('button', { name: 'backToTop' });
  button.focus();
  fireEvent.click(button);
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

  scrollPage(0);
  expect(document.activeElement).toBe(screen.getByRole('link'));
  await waitFor(() => expect(document.querySelector('.back-to-top-button')).toBeNull());
});

it('jumps without gliding when motion is reduced', () => {
  vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<BackToTop />);
  scrollPage(window.innerHeight + 1);
  fireEvent.click(screen.getByRole('button'));
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
});

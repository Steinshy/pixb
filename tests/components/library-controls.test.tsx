// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import messages from '@/messages/en.json';

const uploads = vi.hoisted(() => ({ dragging: false, choose: vi.fn() }));
vi.mock('@/components/shelf/ShelfUploads', () => ({ useShelfUploads: () => uploads }));

import { LibrarySearch } from '@/components/shelf/LibrarySearch';
import { DATE_ORDERS } from '@/lib/utils/libraryOrder';
import { LibrarySort } from '@/components/shelf/LibrarySort';
import { LibraryUploadCard } from '@/components/shelf/LibraryUploadCard';
import { LiquidHeart } from '@/components/shelf/LiquidHeart';

const wrap = (children: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    {children}
  </NextIntlClientProvider>
);

beforeEach(() => {
  uploads.dragging = false;
  uploads.choose.mockReset();
  window.matchMedia = vi.fn(() => ({ matches: false }) as MediaQueryList);
});
afterEach(cleanup);

it('clears the search from its clear button', () => {
  const onChange = vi.fn();
  render(wrap(<LibrarySearch value="trip" onChange={onChange} />));
  fireEvent.click(screen.getByRole('button', { name: messages.shelf.clearSearch }));
  expect(onChange).toHaveBeenCalledWith('');
});

it('presses the sort face only for a primary pointer without reduced motion', () => {
  const animate = vi.fn();
  render(wrap(<LibrarySort orders={DATE_ORDERS} value="newest" onChange={vi.fn()} />));
  const trigger = screen.getByRole('button');
  const face = trigger.querySelector('.library-sort-face') as HTMLElement;
  face.animate = animate;

  fireEvent.pointerDown(trigger, { button: 2 });
  expect(animate).not.toHaveBeenCalled();

  window.matchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList);
  fireEvent.pointerDown(trigger, { button: 0 });
  expect(animate).not.toHaveBeenCalled();

  window.matchMedia = vi.fn(() => ({ matches: false }) as MediaQueryList);
  fireEvent.pointerDown(trigger, { button: 0 });
  expect(animate).toHaveBeenCalledOnce();
});

it('names the upload card for an active drag and a collection destination', () => {
  uploads.dragging = true;
  render(wrap(<LibraryUploadCard collectionId="7" />));
  const card = screen.getByRole('button', { name: messages.shelf.releaseToUpload });
  expect(card).toHaveTextContent(messages.shelf.dropDestinationCollection);
  fireEvent.click(card);
  expect(uploads.choose).toHaveBeenCalledWith('7');
});

it('fills and drains the heart only when the favorite state changes', () => {
  const { container, rerender } = render(<LiquidHeart filled={false} />);
  const svg = container.querySelector('svg') as SVGSVGElement;
  expect(svg.dataset.motion).toBeUndefined();
  rerender(<LiquidHeart filled />);
  expect(svg.dataset.motion).toBe('fill');
  rerender(<LiquidHeart filled={false} />);
  expect(svg.dataset.motion).toBe('drain');
});

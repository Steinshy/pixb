// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { Dialog } from '@/components/shelf/Dialog';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(reducedMotion: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: reducedMotion })),
  );
  const close = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Preview" onClose={close}>
        <p>File preview</p>
      </Dialog>
    </NextIntlClientProvider>,
  );
  return close;
}

it('keeps scrolling inside the shared dialog body', () => {
  setup(false);
  const dialog = screen.getByRole('dialog');
  const header = dialog.querySelector(':scope > header');
  const body = dialog.querySelector(':scope > .dialog-content');
  expect(header).not.toBeNull();
  expect(body).toHaveTextContent('File preview');
  expect(header?.contains(body)).toBe(false);

  const css = readFileSync('styles/shelf.css', 'utf8');
  expect(css).toMatch(/\.viewer\s*{[^}]*overflow:\s*hidden/);
  expect(css).toMatch(/\.dialog-content\s*{[^}]*overflow-y:\s*auto/);
});

it('keeps the wait cursor for work in progress, not for every disabled button', () => {
  const css = readFileSync('styles/shelf.css', 'utf8');
  expect(css).toMatch(/button:disabled\s*{[^}]*cursor:\s*default/);
  expect(css).not.toMatch(/\n\s*button:disabled\s*{[^}]*cursor:\s*wait/);
  expect(css).toMatch(
    /button\[aria-busy='true'\],\s*button\[data-loading='true'\],\s*\[aria-busy='true'\] button:disabled\s*{\s*cursor:\s*wait/,
  );
  // Arrows with nowhere to go fade away; an arrow waiting for the next page stays.
  expect(css).toMatch(
    /:is\(\.viewer-prev, \.viewer-next\):disabled:not\(\[aria-busy='true'\]\)\s*{[^}]*opacity:\s*0;[^}]*pointer-events:\s*none/,
  );
  expect(readFileSync('styles/mobile-viewer.css', 'utf8')).toMatch(
    /\.mobile-viewer-pagination button:disabled:not\(\[aria-busy='true'\]\)\s*{[^}]*opacity:\s*0;[^}]*pointer-events:\s*none/,
  );
});

it('keeps one inner scroll owner with 1,000 dialog items', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Many items" onClose={() => {}}>
        {Array.from({ length: 1_000 }, (_, index) => (
          <p key={index}>Item {index + 1}</p>
        ))}
      </Dialog>
    </NextIntlClientProvider>,
  );
  const dialog = screen.getByRole('dialog');
  const bodies = dialog.querySelectorAll(':scope > .dialog-content');
  expect(bodies).toHaveLength(1);
  expect(bodies[0].childElementCount).toBe(1_000);
});

it('focuses the first dialog field instead of the close button', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Edit collection" onClose={() => {}}>
        <input aria-label="Title" />
      </Dialog>
    </NextIntlClientProvider>,
  );

  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
});

it('keeps the dialog mounted through its closing motion and handles repeated dismissal once', () => {
  vi.useFakeTimers();
  const close = setup(false);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').parentElement?.getAttribute('data-state')).toBe('closed');
  act(() => vi.advanceTimersByTime(160));
  expect(close).toHaveBeenCalledTimes(1);
});

it('dismisses immediately when reduced motion is preferred', () => {
  const close = setup(true);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(1);
});

it('cancels pending dismissal when the dialog unmounts', () => {
  vi.useFakeTimers();
  const close = setup(false);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  cleanup();
  act(() => vi.runAllTimers());
  expect(close).not.toHaveBeenCalled();
});

it('does not start a closing animation while dismissal is blocked by a pending action', () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  const close = vi.fn();
  const tree = (allowed: boolean) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Pending" onClose={close} canClose={allowed}>
        Content
      </Dialog>
    </NextIntlClientProvider>
  );
  const view = render(tree(false));
  fireEvent.keyDown(document, { key: 'Escape' });
  act(() => vi.advanceTimersByTime(200));
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').parentElement).toHaveAttribute('data-state', 'open');
  view.rerender(tree(true));
  fireEvent.keyDown(document, { key: 'Escape' });
  act(() => vi.advanceTimersByTime(160));
  expect(close).toHaveBeenCalledTimes(1);
});

it('accepts dismissal as soon as a pending action releases the close guard', () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  const close = vi.fn();
  function Harness() {
    const [allowed, setAllowed] = React.useState(false);
    React.useLayoutEffect(() => {
      if (allowed)
        document
          .querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]')
          ?.click();
    }, [allowed]);
    return (
      <NextIntlClientProvider locale="en" messages={messages}>
        <button onClick={() => setAllowed(true)}>Finish action</button>
        <Dialog title="Pending" onClose={close} canClose={allowed}>
          Content
        </Dialog>
      </NextIntlClientProvider>
    );
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Finish action' }));
  act(() => vi.advanceTimersByTime(160));
  expect(close).toHaveBeenCalledTimes(1);
});

it('restores the last focused viewer control after an inert sheet closes', () => {
  const tree = (inactive: boolean, showControl = true) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <button>Background</button>
      <Dialog title="Viewer" onClose={() => {}} inactive={inactive}>
        {showControl && <button>File details</button>}
      </Dialog>
    </NextIntlClientProvider>
  );
  const view = render(tree(false));
  const details = screen.getByRole('button', { name: 'File details' });
  act(() => details.focus());
  view.rerender(tree(true));
  // Browsers remove focus when its ancestor becomes inert; jsdom does not.
  act(() => details.blur());
  expect(document.activeElement).toBe(document.body);
  view.rerender(tree(false));
  expect(details).toHaveFocus();
  view.rerender(tree(true, false));
  view.rerender(tree(false, false));
  expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
});

it('hands focus back with a ring only after keyboard use', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true })),
  );
  function Harness() {
    const [open, setOpen] = React.useState(false);
    const [nested, setNested] = React.useState(false);
    return (
      <NextIntlClientProvider locale="en" messages={messages}>
        <button onClick={() => setOpen(true)}>Open</button>
        {open && (
          <Dialog title="Edit" onClose={() => setOpen(false)} inactive={nested}>
            <input aria-label="Name" />
            <button onClick={() => setNested(true)}>Details</button>
          </Dialog>
        )}
        {nested && (
          <Dialog title="Details" onClose={() => setNested(false)}>
            <button>Inner</button>
          </Dialog>
        )}
      </NextIntlClientProvider>
    );
  }
  render(<Harness />);
  const opener = screen.getByRole('button', { name: 'Open' });
  const focus = vi.spyOn(opener, 'focus');

  // Mouse close from a text field: the opener takes focus quietly.
  act(() => opener.focus());
  fireEvent.click(opener);
  const close = () => screen.getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement;
  fireEvent.pointerDown(close());
  fireEvent.click(close());
  expect(opener).toHaveFocus();
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });

  // Escape: the ring comes back with it.
  fireEvent.click(opener);
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });

  // Closing a nested dialog with the mouse returns quietly to the dialog below it.
  fireEvent.click(opener);
  const details = screen.getByRole('button', { name: 'Details' });
  act(() => details.focus());
  fireEvent.click(details);
  const detailsFocus = vi.spyOn(details, 'focus');
  // Browsers remove focus when its ancestor becomes inert; jsdom does not.
  act(() => (document.activeElement as HTMLElement).blur());
  fireEvent.pointerDown(close());
  fireEvent.click(close());
  expect(detailsFocus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });

  // A press on the backdrop is a pointer close too.
  fireEvent.mouseDown(document.querySelector('.modal-backdrop') as HTMLElement);
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });
});

it.each([false, true])(
  'contains Tab when focus starts outside the active dialog (shift: %s)',
  (shiftKey) => {
    const rects = vi
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <button>Background</button>
        <Dialog title="Viewer" onClose={() => {}}>
          <button>Last control</button>
        </Dialog>
      </NextIntlClientProvider>,
    );
    act(() => screen.getByRole('button', { name: 'Background' }).focus());
    fireEvent.keyDown(document, { key: 'Tab', shiftKey });
    expect(screen.getByRole('button', { name: shiftKey ? 'Last control' : 'Close' })).toHaveFocus();
    rects.mockRestore();
  },
);

it('wraps Tab focus between the first and last dialog controls', () => {
  const rects = vi
    .spyOn(HTMLElement.prototype, 'getClientRects')
    .mockReturnValue([{}] as unknown as DOMRectList);
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Viewer" onClose={() => {}}>
        <button>Middle control</button>
        <button>Last control</button>
      </Dialog>
    </NextIntlClientProvider>,
  );
  const close = screen.getByRole('button', { name: 'Close' });
  const middle = screen.getByRole('button', { name: 'Middle control' });
  const last = screen.getByRole('button', { name: 'Last control' });
  act(() => last.focus());
  fireEvent.keyDown(document, { key: 'Tab' });
  expect(close).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
  expect(last).toHaveFocus();
  act(() => middle.focus());
  expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(true);
  expect(middle).toHaveFocus();
  rects.mockRestore();
});

it('dismisses from the backdrop but not from a press inside the panel', () => {
  const close = setup(true);
  fireEvent.mouseDown(screen.getByText('File preview'));
  expect(close).not.toHaveBeenCalled();
  fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
  expect(close).toHaveBeenCalledOnce();
});

it('reopens instead of closing when an action blocks dismissal mid-animation', () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  const close = vi.fn();
  const tree = (allowed: boolean) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Pending" onClose={close} canClose={allowed}>
        Content
      </Dialog>
    </NextIntlClientProvider>
  );
  const view = render(tree(true));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('dialog').parentElement).toHaveAttribute('data-state', 'closed');
  view.rerender(tree(false));
  act(() => vi.advanceTimersByTime(160));
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').parentElement).toHaveAttribute('data-state', 'open');
});

it('does not take focus when it opens behind another dialog', () => {
  const outside = document.createElement('button');
  document.body.append(outside);
  outside.focus();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog title="Behind" onClose={vi.fn()} inactive>
        <button>Inside</button>
      </Dialog>
    </NextIntlClientProvider>,
  );
  expect(document.activeElement).toBe(outside);
  outside.remove();
});

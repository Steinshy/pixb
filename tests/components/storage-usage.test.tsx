// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import frenchMessages from '@/messages/fr.json';
import type { QuotaType } from '@/types';

const state = vi.hoisted(() => ({
  quota: null as QuotaType | null,
  pendingBytes: 0,
  pendingFileCount: 0,
  dragging: false,
  quotaError: false,
  quotaIssue: false,
  choose: vi.fn(),
  refreshQuota: vi.fn(),
  dismissQuotaIssue: vi.fn(),
  readOnly: false,
}));
vi.mock('@/components/shelf/ShelfUploads', () => ({ useShelfUploads: () => state }));
import { StorageNotice, StorageUploadControl } from '@/components/shelf/StorageUsage';

const quota = (used: number, total: number | null = 1024): QuotaType => ({
  used,
  total,
  unlimited: total === null,
  count: 1,
  readable_used: '',
  readable_total: null,
});
function tree(props: React.ComponentProps<typeof StorageUploadControl> = {}, locale = 'en') {
  return (
    <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? frenchMessages : messages}>
      <StorageUploadControl {...props} />
      <StorageNotice />
    </NextIntlClientProvider>
  );
}
let reduced = false;
let changed: (() => void) | undefined;
let now = 0;
let frameId = 0;
const frames = new Map<number, FrameRequestCallback>();
/** Runs `count` 16ms animation frames. */
function step(count: number) {
  for (let i = 0; i < count; i++) {
    now += 16;
    const due = [...frames.values()];
    frames.clear();
    act(() => due.forEach((callback) => callback(now)));
  }
}
const liquidPaths = (container: HTMLElement) =>
  container.querySelectorAll<SVGPathElement>('svg[viewBox="0 0 140 44"] path');
/** The front surface's height (SVG y, so smaller is higher) at its left and right thirds. */
function edges(container: HTMLElement) {
  const points = (liquidPaths(container)[2].getAttribute('d') ?? '')
    .match(/[ML](-?[\d.]+) (-?[\d.]+)/g)!
    .map((point) => point.slice(1).split(' ').map(Number));
  const mean = (from: number, to: number) => {
    const ys = points.filter(([x]) => x >= from && x <= to).map(([, y]) => y);
    return ys.reduce((sum, y) => sum + y, 0) / ys.length;
  };
  return { left: mean(0, 40), right: mean(100, 140), all: mean(0, 140) };
}
/** Renders the limited button, applies `act` to it, and runs a second of animation. */
function liquidAfter(interact: (upload: HTMLElement, rerender: () => void) => void = () => {}) {
  const view = render(tree());
  const upload = screen.getByRole('button', { name: 'Add files' });
  upload.getBoundingClientRect = () => ({ left: 0, width: 140 }) as DOMRect;
  step(2);
  interact(upload, () => view.rerender(tree()));
  step(60);
  const result = edges(view.container);
  cleanup();
  now = 0;
  return result;
}
const mousePointer = (type: string, clientX: number) => {
  const event = new MouseEvent(type, { bubbles: true, clientX });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
};
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    quota: quota(256),
    pendingBytes: 0,
    pendingFileCount: 0,
    dragging: false,
    quotaError: false,
    quotaIssue: false,
  });
  reduced = false;
  changed = undefined;
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return reduced;
      },
      addEventListener: (_event: string, callback: () => void) => {
        changed = callback;
      },
      removeEventListener: vi.fn(),
    })),
  );
  now = 0;
  frames.clear();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  // A fixed start keeps the surface identical between compared renders.
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps upload usable before quota loads and hides an empty header control', () => {
  state.quota = null;
  const view = render(tree({ collection: 'summer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add files' }));
  expect(state.choose).toHaveBeenCalledWith('summer');
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
  view.rerender(tree({ header: true }));
  expect(view.container).toBeEmptyDOMElement();
});

it('switches the upload button off but keeps storage details when files cannot be added', () => {
  state.quota = quota(100, 1000);
  state.readOnly = true;
  try {
    const view = render(tree({ collection: 'summer' }));
    const upload = screen.getByRole('button', { name: messages.shelf.upload });
    expect(upload).toBeDisabled();
    fireEvent.click(upload);
    expect(state.choose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Your storage: / })).toBeEnabled();
    view.rerender(tree({ header: true }));
    expect(screen.getByRole('button', { name: /Your storage: / })).toBeEnabled();
  } finally {
    state.readOnly = false;
  }
});

it('shows a compact upload summary alongside usage and quota refresh controls', () => {
  state.pendingBytes = 128;
  state.pendingFileCount = 3;
  state.quotaError = true;
  render(tree());
  const trigger = screen.getByRole('button', { name: /Your storage: / });
  expect(trigger).toHaveTextContent('25%');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(state.refreshQuota).toHaveBeenCalledOnce();
  expect(screen.getByText(/768 byte available/)).toBeInTheDocument();
  const queue = within(screen.getByRole('group', { name: 'Upload queue' }));
  expect(queue.getByText('128 byte')).toBeInTheDocument();
  expect(queue.getByText('3 files')).toBeInTheDocument();
  expect(screen.queryByText(/used after this upload/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refreshQuota).toHaveBeenCalledTimes(2);
  expect(state.choose).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: 'Enter' });
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

it('shows the remaining file count in French and clears it when the last file finishes', () => {
  state.pendingFileCount = 1;
  const view = render(tree({ header: true }, 'fr'));
  fireEvent.click(screen.getByRole('button', { name: /Votre stockage/ }));
  const queue = within(screen.getByRole('group', { name: 'File d’envoi' }));
  expect(queue.getByText('1 fichier')).toBeInTheDocument();
  state.pendingFileCount = 0;
  state.pendingBytes = 128;
  view.rerender(tree({ header: true }, 'fr'));
  expect(queue.queryByText('1 fichier')).not.toBeInTheDocument();
  expect(queue.getByText('128 o')).toBeInTheDocument();
});

it('closes on outside pointer, window blur, Escape and leaving the disclosure', () => {
  render(tree());
  const trigger = screen.getByRole('button', { name: /Your storage: / });
  const disclosure = trigger.parentElement!;
  fireEvent.mouseEnter(disclosure);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.mouseLeave(disclosure);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.focus(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.blur(trigger, { relatedTarget: trigger });
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.blur(trigger, { relatedTarget: document.body });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent.pointerDown(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.pointerDown(document.body);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent(window, new Event('blur'));
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

it('returns keyboard focus from details on Escape and positions the popup on resize', () => {
  state.quotaError = true;
  render(tree({ header: true }));
  const trigger = screen.getByRole('button', { name: /Your storage: / });
  fireEvent.click(trigger);
  const details = screen.getByRole('region', { name: 'Your storage' });
  expect(details.style.getPropertyValue('--storage-right')).toBe('-16px');
  fireEvent(window, new Event('resize'));
  act(() => screen.getByRole('button', { name: 'Retry' }).focus());
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

it('shows unlimited storage and queued bytes', () => {
  state.quota = quota(1024 ** 5, null);
  state.pendingBytes = 1024;
  state.dragging = true;
  render(tree());
  expect(screen.getByRole('button', { name: 'Add files' })).toHaveAttribute(
    'data-limited',
    'false',
  );
  const trigger = screen.getByRole('button', { name: /Your storage: / });
  expect(trigger).toHaveTextContent('∞');
  fireEvent.click(trigger);
  expect(screen.getByText('No per-user storage limit.')).toBeInTheDocument();
  const queue = within(screen.getByRole('group', { name: 'Upload queue' }));
  expect(queue.getByText('1 kB')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it.each([0, -1])('treats an invalid total of %s as unlimited', (total) => {
  state.quota = quota(0, total);
  render(tree());
  expect(screen.getByRole('button', { name: /Your storage:/ })).toHaveTextContent('∞');
});

it.each([950, 1024, 2048])(
  'warns at high usage (%s bytes) and clamps remaining storage',
  (used) => {
    state.quota = quota(used);
    render(tree());
    expect(screen.getByRole('status')).toHaveTextContent(
      used >= 1024 ? 'Storage full' : 'Almost full',
    );
    expect(
      screen.queryByRole('button', { name: 'Dismiss storage message' }),
    ).not.toBeInTheDocument();
  },
);

it('prioritizes and dismisses an oversized selection warning', () => {
  state.quotaIssue = true;
  render(tree());
  expect(screen.getByRole('status')).toHaveTextContent('These files won’t fit');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss storage message' }));
  expect(state.dismissQuotaIssue).toHaveBeenCalledOnce();
});

it('keeps the liquid moving on its own', () => {
  const { container } = render(tree());
  const front = liquidPaths(container)[2];
  const first = front.getAttribute('d');
  step(1);
  const drawn = front.getAttribute('d');
  step(30);
  expect(drawn).not.toBe(first);
  expect(front.getAttribute('d')).not.toBe(drawn);
});

it('tips the surface toward a hovering mouse and follows it across the button', () => {
  const still = liquidAfter();
  const right = liquidAfter((upload) => fireEvent(upload, mousePointer('pointerover', 130)));
  // Water rises (smaller y) on the cursor's side and falls on the other.
  expect(right.right).toBeLessThan(still.right - 1);
  expect(right.left).toBeGreaterThan(still.left + 1);
  const left = liquidAfter((upload) => {
    fireEvent(upload, mousePointer('pointerover', 130));
    step(30);
    fireEvent(upload, mousePointer('pointermove', 10));
  });
  expect(left.left).toBeLessThan(left.right);
  // Touch has no hover: the surface stays as it was.
  const touch = liquidAfter((upload) => {
    fireEvent(upload, new MouseEvent('pointerover', { bubbles: true, clientX: 130 }));
    fireEvent(upload, new MouseEvent('pointermove', { bubbles: true, clientX: 10 }));
  });
  expect(touch).toEqual(still);
});

it('settles after the mouse leaves', () => {
  const left = liquidAfter((upload) => {
    fireEvent(upload, mousePointer('pointerover', 130));
    step(30);
    fireEvent(upload, mousePointer('pointerout', 130));
    step(300);
  });
  const untouched = liquidAfter(() => step(330));
  expect(Math.abs(left.left - untouched.left)).toBeLessThan(0.2);
  expect(Math.abs(left.right - untouched.right)).toBeLessThan(0.2);
});

it('splashes on press and keyboard activation, and swells under keyboard focus', () => {
  const still = liquidAfter();
  const pressed = liquidAfter((upload) => fireEvent.pointerDown(upload, { clientX: 70 }));
  expect(pressed).not.toEqual(still);
  const keyed = liquidAfter((upload) => fireEvent.keyDown(upload, { key: 'Enter' }));
  expect(keyed).not.toEqual(still);
  const otherKey = liquidAfter((upload) => fireEvent.keyDown(upload, { key: 'a' }));
  expect(otherKey).toEqual(still);
  const clicked = liquidAfter((upload) => {
    // A mouse focus has no visible ring, so it doesn't swell the water.
    fireEvent.focus(upload);
  });
  expect(clicked).toEqual(still);
  const focused = liquidAfter((upload) => {
    vi.spyOn(upload, 'matches').mockReturnValue(true);
    fireEvent.focus(upload);
  });
  expect(focused).not.toEqual(still);
  const blurred = liquidAfter((upload) => {
    vi.spyOn(upload, 'matches').mockReturnValue(true);
    fireEvent.focus(upload);
    fireEvent.blur(upload);
    step(200);
  });
  const blurredTwin = liquidAfter(() => step(200));
  expect(Math.abs(blurred.all - blurredTwin.all)).toBeLessThan(0.05);
});

it('lifts and stirs the surface while files are dragged over the page', () => {
  const still = liquidAfter();
  const dragged = liquidAfter((_upload, rerender) => {
    state.dragging = true;
    rerender();
  });
  expect(dragged.all).toBeLessThan(still.all - 2);
});

it('sloshes when the stored or queued level changes, but not on the first quota load', () => {
  const still = liquidAfter();
  const grown = liquidAfter((_upload, rerender) => {
    state.quota = quota(512);
    rerender();
  });
  expect(Math.abs(grown.left - grown.right - (still.left - still.right))).toBeGreaterThan(1);
  const queued = liquidAfter((_upload, rerender) => {
    state.pendingBytes = 256;
    rerender();
  });
  expect(queued).not.toEqual(still);
  // A quota arriving after the page loads isn't a change the user made.
  const fresh = render(tree());
  step(60);
  const loadedAtOnce = edges(fresh.container);
  cleanup();
  now = 0;
  state.quota = null;
  const late = render(tree());
  step(2);
  state.quota = quota(256);
  late.rerender(tree());
  step(60);
  expect(edges(late.container)).toEqual(loadedAtOnce);
});

it('holds a still surface under reduced motion and resumes when it is turned off', () => {
  reduced = true;
  const { container } = render(tree());
  const front = liquidPaths(container)[2];
  expect(frames.size).toBe(0);
  const still = front.getAttribute('d');
  fireEvent(screen.getByRole('button', { name: 'Add files' }), mousePointer('pointerover', 130));
  step(30);
  expect(front.getAttribute('d')).toBe(still);
  reduced = false;
  act(() => changed?.());
  step(30);
  expect(front.getAttribute('d')).not.toBe(still);
  reduced = true;
  act(() => changed?.());
  expect(frames.size).toBe(0);
  const frozen = front.getAttribute('d');
  step(30);
  expect(front.getAttribute('d')).toBe(frozen);
});

it('keeps unlimited storage free of liquid and animation', () => {
  state.quota = quota(0, null);
  const { container } = render(tree());
  expect(liquidPaths(container)).toHaveLength(0);
  expect(frames.size).toBe(0);
});

it('stops animating when the control goes away', () => {
  const view = render(tree());
  step(2);
  expect(frames.size).toBe(1);
  view.unmount();
  expect(frames.size).toBe(0);
});

it('shows an empty level for unused storage', () => {
  state.quota = quota(0);
  const { container } = render(tree());
  expect(liquidPaths(container)[2].parentElement).toHaveStyle({ opacity: '0' });
});

it('tolerates its quota disappearing while the details are open', () => {
  const view = render(tree());
  fireEvent.click(screen.getByRole('button', { name: /Your storage: / }));
  state.quota = null;
  expect(() => view.rerender(tree())).not.toThrow();
});

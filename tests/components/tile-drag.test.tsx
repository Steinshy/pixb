// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryFile } from '@/types/library';
import { TileDrag } from '@/components/shelf/library/TileDrag';
import { dropPlace, placeFiles } from '@/components/shelf/library/libraryPages';

const WIDTH = 100;
const file = (id: number) =>
  ({
    id: String(id),
    name: `Photo ${id}.jpg`,
    mime: 'image/jpeg',
    kind: 'image',
    links: { thumbnail: null },
  }) as LibraryFile;
const files = [1, 2, 3, 4].map(file);
const onMove = vi.fn();
const open = vi.fn();
// jsdom has no layout: four tiles of 100px stand side by side.
const rect = (left: number, width: number) =>
  ({ left, right: left + width, top: 0, bottom: WIDTH, width, height: WIDTH }) as DOMRect;
let frames: FrameRequestCallback[];

function grid(props: Partial<React.ComponentProps<typeof TileDrag>> = {}) {
  return (
    <div data-testid="grid">
      {files.map(({ id }) => (
        <article className="picture" data-motion-key={id} key={id}>
          <button className="picture-open" onClick={() => open(id)}>
            {id}
          </button>
          <button className="favorite">heart {id}</button>
        </article>
      ))}
      <TileDrag files={files} selected={[]} more={false} onMove={onMove} {...props} />
    </div>
  );
}
function show(props: Partial<React.ComponentProps<typeof TileDrag>> = {}) {
  const view = render(grid(props));
  screen.getByTestId('grid').getBoundingClientRect = () => rect(0, 4 * WIDTH);
  document.querySelectorAll<HTMLElement>('.picture').forEach((tile, index) => {
    tile.getBoundingClientRect = () => rect(index * WIDTH, WIDTH);
  });
  return view;
}
const button = (id: number) => screen.getByRole('button', { name: String(id) });
const press = (id: number, init: PointerEventInit = {}) =>
  fireEvent.pointerDown(button(id), {
    pointerType: 'mouse',
    button: 0,
    clientX: id * WIDTH - 50,
    clientY: 50,
    ...init,
  });
const moveTo = (clientX: number, clientY = 50) =>
  fireEvent.pointerMove(document, { clientX, clientY });
const drop = () => fireEvent.pointerUp(document);
const line = () => document.querySelector<HTMLElement>('.tile-drop-line')!;
const dragged = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-dragged]')).map(
    (tile) => tile.dataset.motionKey,
  );

beforeEach(() => {
  vi.clearAllMocks();
  onMove.mockResolvedValue(undefined);
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  document.elementFromPoint = (x, y) =>
    y < 0 || y > WIDTH
      ? document.body
      : document.querySelectorAll('.picture')[Math.floor(x / WIDTH)];
});
afterEach(async () => {
  cleanup();
  // A drag swallows the click that ends it until the next turn: not the first one of the next test.
  await new Promise((resolve) => setTimeout(resolve));
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'elementFromPoint');
});

it('drops a tile on the side of another one the pointer is on', async () => {
  show();
  press(4);
  moveTo(110);
  expect(dragged()).toEqual(['4']);
  expect(document.querySelector('.tile-drag-preview')).toBeInTheDocument();
  expect(line().hidden).toBe(false);
  await act(async () => drop());
  expect(onMove).toHaveBeenLastCalledWith(['4'], { before: '2' });
  expect(dragged()).toEqual([]);
  expect(line().hidden).toBe(true);
  expect(document.querySelector('.tile-drag-preview')).not.toBeInTheDocument();

  press(1);
  moveTo(390);
  await act(async () => drop());
  expect(onMove).toHaveBeenLastCalledWith(['1'], 'end');
});

it('takes the whole selection along, in the order on screen, unless another tile is dragged', async () => {
  show({ selected: ['4', '2'] });
  press(4);
  moveTo(10);
  expect(document.querySelector('.tile-drag-count')).toHaveTextContent('2');
  await act(async () => drop());
  expect(onMove).toHaveBeenLastCalledWith(['2', '4'], { before: '1' });
  press(3);
  moveTo(10);
  await act(async () => drop());
  expect(onMove).toHaveBeenLastCalledWith(['3'], { before: '1' });
});

it('leaves a click alone, but does not open the file a drag ends on', async () => {
  show();
  press(1);
  moveTo(53);
  drop();
  fireEvent.click(button(1));
  expect(open).toHaveBeenCalledTimes(1);
  press(1);
  moveTo(210);
  await act(async () => {
    drop();
    fireEvent.click(button(3));
  });
  expect(open).toHaveBeenCalledTimes(1);
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  fireEvent.click(button(3));
  expect(open).toHaveBeenCalledTimes(2);
});

it('changes nothing for its own place, outside the grid, or an end that is not loaded', async () => {
  const view = show();
  press(2);
  moveTo(290 - WIDTH);
  expect(line().hidden).toBe(true);
  drop();
  press(2);
  moveTo(10);
  moveTo(10, 400);
  expect(line().hidden).toBe(true);
  drop();
  view.unmount();
  show({ more: true });
  press(2);
  moveTo(390);
  drop();
  expect(onMove).not.toHaveBeenCalled();
  expect(dragged()).toEqual([]);
});

it('cancels with Escape without passing it on, and the release is no click', async () => {
  const passed = vi.fn();
  window.addEventListener('keydown', passed);
  show();
  press(4);
  moveTo(10);
  fireEvent.keyDown(document.body, { key: 'a' });
  expect(passed).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(passed).toHaveBeenCalledTimes(1);
  expect(dragged()).toEqual([]);
  drop();
  fireEvent.click(button(1));
  expect(onMove).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  window.removeEventListener('keydown', passed);
});

it.each([
  ['the window loses focus', () => fireEvent.blur(window)],
  ['the browser takes the pointer', () => fireEvent.pointerCancel(document)],
])('lets go when %s', (_when, leave) => {
  show();
  press(4);
  moveTo(10);
  leave();
  drop();
  expect(dragged()).toEqual([]);
  expect(document.documentElement).not.toHaveClass('dragging-tiles');
  expect(onMove).not.toHaveBeenCalled();
});

it('ignores touch, other buttons and the controls on a tile', () => {
  show();
  press(4, { pointerType: 'touch' });
  moveTo(10);
  press(4, { button: 2 });
  moveTo(10);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'heart 4' }), {
    pointerType: 'mouse',
    button: 0,
  });
  moveTo(10);
  expect(dragged()).toEqual([]);
});

it('keeps tiles marked and starts no other drag until the move is saved', async () => {
  let finish = () => {};
  onMove.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  show();
  press(4);
  moveTo(10);
  drop();
  expect(dragged()).toEqual(['4']);
  press(3);
  moveTo(10);
  expect(dragged()).toEqual(['4']);
  await act(async () => finish());
  expect(dragged()).toEqual([]);
  press(3);
  moveTo(10);
  expect(dragged()).toEqual(['3']);
});

it('scrolls near the top and bottom edge, and stops when the drag ends', async () => {
  const scrollBy = vi.fn();
  vi.stubGlobal('scrollBy', scrollBy);
  show();
  press(4);
  moveTo(10, 50);
  frames.at(-1)!(0);
  expect(scrollBy.mock.lastCall![1]).toBeLessThan(0);
  moveTo(10, window.innerHeight - 5);
  frames.at(-1)!(0);
  expect(scrollBy.mock.lastCall![1]).toBeGreaterThan(0);
  scrollBy.mockClear();
  moveTo(10, 300);
  frames.at(-1)!(0);
  expect(scrollBy).not.toHaveBeenCalled();
  drop();
  expect(frames).toEqual([]);
});

it('keeps the last place between two tiles, and has none outside the window', async () => {
  show();
  const { elementFromPoint } = document;
  press(4);
  moveTo(110);
  document.elementFromPoint = () => screen.getByTestId('grid');
  moveTo(100);
  expect(line().hidden).toBe(false);
  await act(async () => drop());
  expect(onMove).toHaveBeenLastCalledWith(['4'], { before: '2' });
  press(4);
  document.elementFromPoint = elementFromPoint;
  moveTo(110);
  document.elementFromPoint = () => null;
  moveTo(110, -20);
  expect(line().hidden).toBe(true);
  drop();
  expect(onMove).toHaveBeenCalledOnce();
});

it('does not drag a tile that is on its way out of the list', () => {
  show({ files: files.slice(1) });
  press(1);
  moveTo(210);
  expect(dragged()).toEqual([]);
  expect(document.documentElement).not.toHaveClass('dragging-tiles');
  drop();
  expect(onMove).not.toHaveBeenCalled();
});

it('places nothing when a file or the place is not in the list', () => {
  expect(placeFiles(files, ['1', '9'], 'end')).toBeNull();
  expect(placeFiles(files, ['1'], { before: '9' })).toBeNull();
});

it('counts a place beside files that move along as the next one that stays', () => {
  expect(dropPlace(files, ['2', '3'], '2', false, false)).toBeNull();
  expect(dropPlace(files, ['1', '3'], '2', true, false)).toEqual({ before: '4' });
  expect(dropPlace(files, ['3', '4'], '4', true, false)).toBeNull();
  expect(dropPlace(files, ['1', '4'], '4', true, false)).toBe('end');
  expect(dropPlace(files, ['1', '4'], '4', true, true)).toBeNull();
});

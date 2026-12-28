import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LibraryFile } from '@/types/library';
import { FileThumbnail } from '../FileThumbnail';
import { dropPlace } from './libraryPages';
import type { Destination } from './useLibraryFeed';

const START_DISTANCE = 6;
const SCROLL_EDGE = 90;
const SCROLL_STEP = 22;

/**
 * Drags tiles of the grid it sits in with a mouse; touch and keyboard use Move instead. It marks
 * the page directly while dragging, so a thousand tiles are not drawn again at every step.
 */
export function TileDrag({
  files,
  selected,
  more,
  onMove,
}: {
  files: LibraryFile[];
  selected: string[];
  /** Whether files follow the loaded ones, so the last tile is not the end. */
  more: boolean;
  /** Settles once the move is saved, or has failed. */
  onMove: (ids: string[], to: Destination) => Promise<void>;
}) {
  const line = useRef<HTMLSpanElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<{ file: LibraryFile; count: number } | null>(null);
  const latest = useRef({ files, selected, more, onMove });
  const pointer = useRef({ x: 0, y: 0 });
  const follow = () => {
    if (preview.current)
      preview.current.style.translate = `${pointer.current.x + 14}px ${pointer.current.y + 14}px`;
  };
  useLayoutEffect(() => {
    latest.current = { files, selected, more, onMove };
  });
  useLayoutEffect(follow, [held]);
  useEffect(() => {
    const mark = line.current as HTMLSpanElement;
    const grid = mark.parentElement as HTMLElement;
    const page = document.documentElement;
    let pressed: { id: string; x: number; y: number } | null = null;
    let ids: string[] = [];
    let place: Destination | null = null;
    let frame = 0;
    let saving = false;

    const tileOf = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>('.picture') : null;
    const clear = () => {
      place = null;
      ids = [];
      mark.hidden = true;
      grid.querySelectorAll('[data-dragged]').forEach((tile) => {
        tile.removeAttribute('data-dragged');
      });
    };
    /** Lets go of the tiles; the button may still be down. */
    const release = () => {
      cancelAnimationFrame(frame);
      page.classList.remove('dragging-tiles');
      setHeld(null);
    };
    const aim = () => {
      const { x, y } = pointer.current;
      const area = grid.getBoundingClientRect();
      const inside = x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
      const tile = tileOf(document.elementFromPoint(x, y));
      // Between two tiles the last place stays; away from the grid there is none.
      if (inside && (!tile || !grid.contains(tile))) return;
      place = null;
      if (tile && inside) {
        const box = tile.getBoundingClientRect();
        const after = x > box.left + box.width / 2;
        const now = latest.current;
        place = dropPlace(now.files, ids, tile.dataset.motionKey!, after, now.more);
        const gap = Number.parseFloat(getComputedStyle(grid).columnGap) || 0;
        const edge = after
          ? tile.offsetLeft + tile.offsetWidth + gap / 2
          : tile.offsetLeft - gap / 2;
        mark.style.left = `${edge}px`;
        mark.style.top = `${tile.offsetTop}px`;
        mark.style.height = `${tile.offsetHeight}px`;
      }
      mark.hidden = !place;
    };
    const scroll = () => {
      const { y } = pointer.current;
      const below = y - (window.innerHeight - SCROLL_EDGE);
      const above = SCROLL_EDGE - y;
      const pull = Math.min(1, Math.max(above, below, 0) / SCROLL_EDGE);
      if (pull) {
        window.scrollBy(0, (above > 0 ? -1 : 1) * Math.ceil(pull * SCROLL_STEP));
        aim();
      }
      frame = requestAnimationFrame(scroll);
    };
    const begin = (id: string) => {
      const { files: all, selected: chosen } = latest.current;
      const file = all.find((item) => item.id === id);
      if (!file) return;
      const together = new Set(chosen.includes(id) ? chosen : [id]);
      ids = all.filter((item) => together.has(item.id)).map((item) => item.id);
      grid.querySelectorAll<HTMLElement>('.picture').forEach((tile) => {
        if (together.has(tile.dataset.motionKey!)) tile.dataset.dragged = '';
      });
      page.classList.add('dragging-tiles');
      setHeld({ file, count: ids.length });
      frame = requestAnimationFrame(scroll);
    };
    const move = (event: PointerEvent) => {
      // It only listens between a press and its release.
      const from = pressed!;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (!ids.length) {
        if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < START_DISTANCE) return;
        begin(from.id);
        if (!ids.length) return stop();
      }
      follow();
      aim();
    };
    // The click that ends a drag must not open the file under it.
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const dragged = () => {
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
    };
    const stop = () => {
      pressed = null;
      release();
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', drop);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
    };
    const cancel = () => {
      clear();
      stop();
    };
    function drop() {
      const to = place;
      if (ids.length) dragged();
      stop();
      if (!to) return clear();
      // The tiles stay marked until the move is saved, which is when they glide to their place.
      saving = true;
      void latest.current.onMove(ids, to).finally(() => {
        saving = false;
        clear();
      });
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !ids.length) return;
      event.preventDefault();
      event.stopPropagation();
      clear();
      stop();
      // The button is still down: letting go of it is not a click either.
      document.addEventListener('pointerup', dragged, { once: true });
    }
    const press = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || saving || pressed) return;
      const target = event.target as Element;
      const id = target.closest('.picture-open') && tileOf(target)?.dataset.motionKey;
      if (!id) return;
      pressed = { id, x: event.clientX, y: event.clientY };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', drop);
      document.addEventListener('pointercancel', cancel);
      document.addEventListener('keydown', escape, true);
      window.addEventListener('blur', cancel);
    };
    grid.addEventListener('pointerdown', press);
    return () => {
      grid.removeEventListener('pointerdown', press);
      cancel();
    };
  }, []);
  return (
    <>
      <span className="tile-drop-line" ref={line} hidden aria-hidden="true" />
      {held &&
        createPortal(
          <div className="tile-drag-preview" ref={preview} aria-hidden="true">
            <FileThumbnail file={held.file} priority compact />
            {held.count > 1 && <span className="tile-drag-count">{held.count}</span>}
          </div>,
          document.body,
        )}
    </>
  );
}

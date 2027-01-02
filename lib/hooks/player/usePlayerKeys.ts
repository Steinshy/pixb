'use client';
import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';

/** Space plays or pauses from anywhere on the page; in fullscreen the arrow keys seek. */
export function usePlayerKeys(
  root: RefObject<HTMLElement | null>,
  { toggle, seekBy }: { toggle: () => void; seekBy?: (steps: number) => void },
) {
  // The viewer opens with one of its arrows focused, so focus alone does not mean the user chose
  // that button. Moving there with Tab does.
  const tabbed = useRef(false);
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Tab') tabbed.current = true;
    const player = root.current;
    if (!player || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const dialog = target.closest('[role="dialog"]');
    if (player.closest('[inert]') || (dialog && !dialog.contains(player))) return;
    if (target.closest('input,textarea,select,[contenteditable],[role="menu"],[role="listbox"]'))
      return;
    if (event.key === ' ') {
      if (tabbed.current && target.closest('button,summary')) return;
      event.preventDefault();
      if (!event.repeat) toggle();
    } else if (seekBy && document.fullscreenElement === player) {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      // Outside fullscreen the arrows change file, which would close this view.
      event.preventDefault();
      seekBy(step);
    }
  });
  useEffect(() => {
    const point = () => {
      tabbed.current = false;
    };
    document.addEventListener('keydown', press);
    document.addEventListener('pointerdown', point);
    return () => {
      document.removeEventListener('keydown', press);
      document.removeEventListener('pointerdown', point);
    };
  }, []);
}

import { useEffect, useRef } from 'react';

/** Left and right arrows move between files while a viewer is open. */
export function useViewerKeys(active: boolean, onNavigate: (direction: -1 | 1) => void) {
  const navigate = useRef(onNavigate);
  useEffect(() => {
    navigate.current = onNavigate;
  });
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || target.closest('.mobile-sheet')) return;
      if (target.closest('input,textarea,select,video,audio')) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      navigate.current(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [active]);
}

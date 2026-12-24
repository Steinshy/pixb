import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

/** Marks what is dragged from the page itself, such as a photo. */
export const INTERNAL_DRAG_TYPE = 'application/x-pixb-internal-drag';

export function useUploadDrop(
  add: (files: File[], target?: string) => Promise<void> | undefined,
  enabled = true,
) {
  const path = usePathname();
  const pathRef = useRef(path);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    pathRef.current = path;
  }, [path]);
  useEffect(() => {
    // Without uploads, a dropped file falls through to the browser as on any other page.
    if (!enabled) return;
    const activeCollection = () => /^\/collections\/(\d+)$/.exec(pathRef.current)?.[1];
    const isInternalDrag = (e: DragEvent) => e.dataTransfer?.types?.includes(INTERNAL_DRAG_TYPE);
    // Browsers can expose dragged page images as Files, just like an OS drop.
    // Mark their origin on the drag itself so cancellation cannot leave stale state.
    const start = (e: DragEvent) => {
      if (!e.defaultPrevented) e.dataTransfer?.setData(INTERNAL_DRAG_TYPE, '1');
    };
    const resetDrag = () => {
      dragDepth.current = 0;
      setDragging(false);
    };
    const enter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files') && !isInternalDrag(e)) {
        e.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }
    };
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = isInternalDrag(e) ? 'none' : 'copy';
      }
    };
    const leave = () => {
      if (dragDepth.current > 0 && --dragDepth.current === 0) resetDrag();
    };
    const drop = (e: DragEvent) => {
      resetDrag();
      // Already taken by a place of its own, such as the ZIP files of an import.
      if (e.defaultPrevented || !e.dataTransfer?.files.length) return;
      e.preventDefault();
      if (isInternalDrag(e)) return;
      void add(Array.from(e.dataTransfer.files), activeCollection());
    };
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,[contenteditable]')) return;
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length) {
        e.preventDefault();
        void add(files, activeCollection());
      }
    };
    document.addEventListener('dragstart', start);
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragover', over);
    document.addEventListener('dragleave', leave);
    document.addEventListener('drop', drop);
    document.addEventListener('dragend', resetDrag);
    window.addEventListener('blur', resetDrag);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('dragstart', start);
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragover', over);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('drop', drop);
      document.removeEventListener('dragend', resetDrag);
      window.removeEventListener('blur', resetDrag);
      document.removeEventListener('paste', paste);
    };
  }, [add, enabled]);
  return dragging;
}

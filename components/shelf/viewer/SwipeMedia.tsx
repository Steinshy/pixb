'use client';

import { useRef } from 'react';
import type { MediaDisplayFile } from '@/types/library';
import { FilePreview } from '../FilePreview';

/** Leave playback and document gestures to their own controls. */
export function SwipeMedia({
  file,
  onNavigate,
}: {
  file: MediaDisplayFile;
  onNavigate: (direction: -1 | 1) => void;
}) {
  const start = useRef<{ x: number; y: number; time: number; id: number } | null>(null);
  return (
    <div
      className="mobile-viewer-other-media"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const target = event.target as HTMLElement;
        if (target.closest('button,a,video,audio,object,input,[role="slider"]')) return;
        if (start.current) {
          start.current = null;
          return;
        }
        start.current = {
          x: event.clientX,
          y: event.clientY,
          time: Date.now(),
          id: event.pointerId,
        };
        // Captured here, a tap would no longer reach the line that folds its section.
        if (!target.closest('summary')) event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={(event) => {
        const first = start.current;
        start.current = null;
        if (!first || first.id !== event.pointerId) return;
        // The pointer was selecting text.
        if (document.getSelection()?.isCollapsed === false) return;
        const dx = event.clientX - first.x,
          dy = event.clientY - first.y;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4 && Date.now() - first.time < 900)
          onNavigate(dx < 0 ? 1 : -1);
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
    >
      <FilePreview file={file} />
    </div>
  );
}

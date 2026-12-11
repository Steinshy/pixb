import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { MediaDimensions, Point } from './imageTypes';

export type ImageZoom = ReturnType<typeof useImageZoom>;

export function useImageZoom({
  onDimensions,
  onNavigate,
}: {
  onDimensions: (dimensions: MediaDimensions) => void;
  onNavigate?: (direction: -1 | 1) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [dimensions, setDimensions] = useState<MediaDimensions | null>(null);
  const [bounds, setBounds] = useState({ width: 1, height: 1 });
  const [failed, setFailed] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const fit = dimensions
    ? Math.min(1, bounds.width / dimensions.width, bounds.height / dimensions.height)
    : 1;
  const width = dimensions ? dimensions.width * fit : 0;
  const height = dimensions ? dimensions.height * fit : 0;
  const maxScale = Math.max(4, 1 / fit);

  useLayoutEffect(() => {
    const element = stage.current as HTMLDivElement;
    setBounds({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(() => {
      setBounds({ width: element.clientWidth, height: element.clientHeight });
      setView({ scale: 1, x: 0, y: 0 });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function constrain(scale: number, x: number, y: number) {
    scale = Math.max(1, Math.min(maxScale, scale));
    const limitX = Math.max(0, (width * scale - bounds.width) / 2);
    const limitY = Math.max(0, (height * scale - bounds.height) / 2);
    return {
      scale,
      x: Math.max(-limitX, Math.min(limitX, x)),
      y: Math.max(-limitY, Math.min(limitY, y)),
    };
  }
  function zoom(scale: number) {
    setView((v) => constrain(scale, v.x, v.y));
  }
  function toggleZoom(point?: Point) {
    if (!onNavigate || view.scale > 1 || !point || !stage.current) {
      zoom(view.scale > 1 ? 1 : onNavigate ? 2.5 : Math.max(2, 1 / fit));
      return;
    }
    const rect = stage.current.getBoundingClientRect();
    const scale = Math.min(2.5, maxScale);
    setView(
      constrain(
        scale,
        (rect.left + rect.width / 2 - point.x) * (scale - 1),
        (rect.top + rect.height / 2 - point.y) * (scale - 1),
      ),
    );
  }
  const ready = useCallback(
    (element: HTMLImageElement) => {
      if (!element.naturalWidth) return;
      const size = { width: element.naturalWidth, height: element.naturalHeight };
      // Only the mounted stage's image can finish loading.
      const { clientWidth, clientHeight } = stage.current as HTMLDivElement;
      setBounds({ width: clientWidth, height: clientHeight });
      setDimensions(size);
      onDimensions(size);
    },
    [onDimensions],
  );
  // Account for images that finished loading before hydration.
  useEffect(() => {
    const element = image.current;
    if (element?.complete) {
      if (element.naturalWidth) ready(element);
      else setFailed(true);
    }
  }, [ready]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (dimensions && !failed) toggleZoom();
    }
    if (event.key === 'Escape' && view.scale > 1) {
      zoom(1);
      if (onNavigate) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    const directions: Record<string, Point> = {
      ArrowLeft: { x: 60, y: 0 },
      ArrowRight: { x: -60, y: 0 },
      ArrowUp: { x: 0, y: 60 },
      ArrowDown: { x: 0, y: -60 },
    };
    const direction = directions[event.key];
    if (direction && view.scale > 1) {
      event.preventDefault();
      setView((v) => constrain(v.scale, v.x + direction.x, v.y + direction.y));
    }
  }

  return {
    stage,
    image,
    dimensions,
    setDimensions,
    bounds,
    failed,
    setFailed,
    interacting,
    setInteracting,
    view,
    setView,
    fit,
    maxScale,
    constrain,
    zoom,
    toggleZoom,
    ready,
    onKeyDown,
  };
}

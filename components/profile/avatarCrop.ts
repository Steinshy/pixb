import {
  Dispatch,
  MutableRefObject,
  SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

export type Point = { x: number; y: number };

export const OUTPUT_SIZE = 512;
export const CROP_INSET_RATIO = 0.06;

// Tracks the crop viewport width and rescales the offset when it resizes.
export function useCropViewport(
  dragRef: MutableRefObject<unknown>,
  setOffset: Dispatch<SetStateAction<Point>>,
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportElement, setViewportElement] = useState<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState(320);
  const attachViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    setViewportElement(element);
  }, []);
  useEffect(() => {
    if (!viewportElement) return;
    let previousSize = viewportElement.clientWidth || 320;
    setViewportSize(previousSize);
    const resize = () => {
      const nextSize = viewportElement.clientWidth;
      if (!nextSize || nextSize === previousSize) return;
      const ratio = nextSize / previousSize;
      previousSize = nextSize;
      dragRef.current = null;
      setViewportSize(nextSize);
      setOffset((current) => ({ x: current.x * ratio, y: current.y * ratio }));
    };
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(resize);
    observer.observe(viewportElement);
    return () => observer.disconnect();
  }, [viewportElement, dragRef, setOffset]);
  return { viewportRef, attachViewport, viewportSize };
}

export type CropGeometry = {
  viewportSize: number;
  cropSize: number;
  scale: number;
  width: number;
  height: number;
};

// Draws the visible crop onto a square canvas and returns it as an avatar file.
export async function renderCrop(
  image: HTMLImageElement,
  source: File,
  geometry: CropGeometry,
  offset: Point,
  imageSize: { width: number; height: number },
): Promise<File> {
  const { viewportSize, cropSize, scale, width, height } = geometry;
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');

  const cropInset = viewportSize * CROP_INSET_RATIO;
  const outputScale = OUTPUT_SIZE / cropSize;
  context.drawImage(
    image,
    (viewportSize / 2 - width / 2 + offset.x - cropInset) * outputScale,
    (viewportSize / 2 - height / 2 + offset.y - cropInset) * outputScale,
    imageSize.width * scale * outputScale,
    imageSize.height * scale * outputScale,
  );

  const outputType = source.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('Unable to crop image'))),
      outputType,
      0.92,
    );
  });
  const extension = outputType === 'image/png' ? 'png' : 'jpg';
  return new File([blob], `avatar.${extension}`, { type: outputType });
}

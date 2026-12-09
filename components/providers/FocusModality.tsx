'use client';

import { useEffect } from 'react';

const ATTRIBUTE = 'data-focus-modality';

export function FocusModality() {
  useEffect(() => {
    const root = document.documentElement;
    const usePointer = () => root.setAttribute(ATTRIBUTE, 'pointer');
    const useKeyboard = () => root.removeAttribute(ATTRIBUTE);

    document.addEventListener('pointerdown', usePointer, true);
    document.addEventListener('keydown', useKeyboard, true);
    return () => {
      document.removeEventListener('pointerdown', usePointer, true);
      document.removeEventListener('keydown', useKeyboard, true);
      root.removeAttribute(ATTRIBUTE);
    };
  }, []);

  return null;
}

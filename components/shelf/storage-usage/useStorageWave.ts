import { useEffect, useLayoutEffect, useRef } from 'react';

export function useStorageWave(used: number, pendingBytes: number) {
  const wave = useRef<SVGGElement>(null);
  const hoverWave = useRef<SVGGElement>(null);
  const hoverMotion = useRef<Animation | null>(null);
  const interaction = useRef({ hover: false, focus: false });
  const previous = useRef({ used, pendingBytes });

  function moveWave() {
    const element = hoverWave.current;
    if (!element) return;
    const style = getComputedStyle(element);
    const from = style.transform;
    hoverMotion.current?.cancel();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const active = interaction.current.hover || interaction.current.focus;
    hoverMotion.current = element.animate(
      active
        ? [
            { transform: from },
            { transform: 'translateX(12px)', offset: 0.25 },
            { transform: 'translateX(-12px)', offset: 0.75 },
            { transform: from },
          ]
        : [{ transform: from }, { transform: 'translateX(0)' }],
      {
        duration: active ? 3200 : 600,
        iterations: active ? Infinity : 1,
        easing: active
          ? 'ease-in-out'
          : style.getPropertyValue('--motion-ease').trim() || 'ease-out',
      },
    );
  }

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const stop = () => {
      if (reducedMotion?.matches) hoverMotion.current?.cancel();
    };
    reducedMotion?.addEventListener('change', stop);
    return () => {
      reducedMotion?.removeEventListener('change', stop);
      hoverMotion.current?.cancel();
    };
  }, []);

  useLayoutEffect(() => {
    if (previous.current.used !== used || previous.current.pendingBytes !== pendingBytes) {
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        wave.current?.animate?.(
          [
            { transform: 'translateX(-8px)' },
            { transform: 'translateX(5px)', offset: 0.4 },
            { transform: 'translateX(-2px)', offset: 0.72 },
            { transform: 'translateX(0)' },
          ],
          { duration: 900, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
      previous.current = { used, pendingBytes };
    }
  }, [used, pendingBytes]);

  return { wave, hoverWave, interaction, moveWave };
}

/**
 * Programmatic focus inherits `:focus-visible` from whatever held focus before it, so returning
 * focus from a text field (which always shows its ring) would light up the opener even after a
 * mouse close. Code that moves focus back knows how the user closed the surface, so it says so.
 */
export type Interaction = 'keyboard' | 'pointer';

/** Keyboard activation of a button dispatches a click with `detail` 0; pointer clicks count up. */
export function interactionOf(event: { type: string; detail?: number }): Interaction {
  if (event.type.startsWith('key')) return 'keyboard';
  if (event.type === 'click') return event.detail === 0 ? 'keyboard' : 'pointer';
  return 'pointer';
}

/** How the element that opened a surface was being used when it opened it. */
export function interactionAt(element: Element | null | undefined): Interaction {
  return element?.matches(':focus-visible') ? 'keyboard' : 'pointer';
}

export function returnFocus(target: HTMLElement | null | undefined, interaction: Interaction) {
  target?.focus({ preventScroll: true, focusVisible: interaction === 'keyboard' });
}

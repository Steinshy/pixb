'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { forwardRef, useCallback, useRef, type ComponentPropsWithoutRef } from 'react';
import { interactionAt, returnFocus, type Interaction } from '@/lib/utils/focusReturn';

/** The trigger that labels a menu: Radix links them with aria-labelledby. */
function triggerOf(content: EventTarget | null) {
  const id = content instanceof HTMLElement ? content.getAttribute('aria-labelledby') : null;
  return id ? document.getElementById(id) : null;
}

/**
 * The shared dropdown menu surface. When it closes it hands focus back to its trigger the way the
 * user last acted on it: with the focus ring after the keyboard, quietly after the pointer.
 */
export const MenuContent = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<typeof DropdownMenu.Content>
>(function MenuContent(
  { onCloseAutoFocus, onInteractOutside, onPointerDownCapture, onKeyDownCapture, ...props },
  ref,
) {
  const interaction = useRef<Interaction>('pointer');
  // Like Radix, a non-modal menu leaves focus where an outside interaction put it.
  const leftOutside = useRef(false);
  // The surface mounts before focus moves into it, so its trigger still shows how it was opened.
  const mount = useCallback(
    (content: HTMLDivElement | null) => {
      if (content) {
        interaction.current = interactionAt(triggerOf(content));
        leftOutside.current = false;
      }
      if (typeof ref === 'function') ref(content);
      else if (ref) ref.current = content;
    },
    [ref],
  );
  return (
    <DropdownMenu.Content
      ref={mount}
      {...props}
      onPointerDownCapture={(event) => {
        interaction.current = 'pointer';
        onPointerDownCapture?.(event);
      }}
      onKeyDownCapture={(event) => {
        interaction.current = 'keyboard';
        onKeyDownCapture?.(event);
      }}
      onInteractOutside={(event) => {
        onInteractOutside?.(event);
        if (!event.defaultPrevented) leftOutside.current = true;
      }}
      onCloseAutoFocus={(event) => {
        onCloseAutoFocus?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        if (!leftOutside.current) returnFocus(triggerOf(event.target), interaction.current);
      }}
    />
  );
});

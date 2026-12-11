import { useCallback, useRef } from 'react';
import { interactionAt, returnFocus, type Interaction } from '@/lib/utils/focusReturn';

export function useCopyText() {
  const clipboardFocus = useRef<{ target: HTMLElement; interaction: Interaction } | null>(null);
  const restoreFocus = useCallback(() => {
    const restore = clipboardFocus.current;
    clipboardFocus.current = null;
    if (
      restore?.target.isConnected &&
      !restore.target.closest('[inert]') &&
      document.activeElement === document.body
    ) {
      returnFocus(restore.target, restore.interaction);
    }
  }, []);
  const copyText = useCallback(async (value: string, origin: Element | null): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      const input = document.createElement('textarea');
      // A rendered page always has an active element.
      const focused = (
        document.activeElement === document.body ? origin : document.activeElement
      ) as HTMLElement;
      const interaction = interactionAt(focused);
      input.value = value;
      input.readOnly = true;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      (focused.closest('[role="dialog"]') || document.body).append(input);
      try {
        input.focus({ preventScroll: true });
        input.select();
        input.setSelectionRange(0, input.value.length);
        return document.execCommand('copy');
      } catch {
        return false;
      } finally {
        input.remove();
        clipboardFocus.current = { target: focused, interaction };
      }
    }
  }, []);
  return { copyText, restoreFocus };
}

export type CopyText = ReturnType<typeof useCopyText>['copyText'];

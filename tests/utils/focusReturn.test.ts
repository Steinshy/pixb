// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { interactionAt, interactionOf, returnFocus } from '@/lib/utils/focusReturn';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('focus return', () => {
  it('reads keyboard activation from keys and zero-detail clicks', () => {
    expect(interactionOf({ type: 'keydown' })).toBe('keyboard');
    expect(interactionOf({ type: 'click', detail: 0 })).toBe('keyboard');
    expect(interactionOf({ type: 'click', detail: 1 })).toBe('pointer');
    expect(interactionOf({ type: 'pointerdown', detail: 0 })).toBe('pointer');
  });

  it('reads how an opener was being used from its visible focus', () => {
    document.body.innerHTML = '<button>Open</button><button>Other</button>';
    const [open, other] = document.querySelectorAll('button');
    open.focus();
    expect(interactionAt(open)).toBe('keyboard');
    expect(interactionAt(other)).toBe('pointer');
    expect(interactionAt(null)).toBe('pointer');
  });

  it('only asks the browser for a visible ring after keyboard use', () => {
    document.body.innerHTML = '<button>Open</button>';
    const button = document.querySelector('button') as HTMLButtonElement;
    const focus = vi.spyOn(button, 'focus');
    returnFocus(button, 'pointer');
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });
    returnFocus(button, 'keyboard');
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
    expect(button).toHaveFocus();
    expect(() => returnFocus(null, 'keyboard')).not.toThrow();
  });
});

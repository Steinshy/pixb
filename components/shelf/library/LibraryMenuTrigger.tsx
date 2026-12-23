import { forwardRef, useRef, type ComponentPropsWithoutRef } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

type Props = Omit<ComponentPropsWithoutRef<'button'>, 'children'> & {
  icon: LucideIcon;
  label: string;
};

/** The button of a menu over the library: an icon, the current choice and a chevron. */
export const LibraryMenuTrigger = forwardRef<HTMLButtonElement, Props>(function LibraryMenuTrigger(
  { icon: Icon, label, onPointerDown, ...props },
  ref,
) {
  const face = useRef<HTMLSpanElement>(null);
  return (
    <button
      type="button"
      className="library-sort-trigger"
      {...props}
      ref={ref}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (event.button !== 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
          return;
        face.current?.animate?.(
          [
            { transform: 'translateY(0)', easing: 'ease-out' },
            { transform: 'translateY(1px)', offset: 0.3, easing: 'ease-out' },
            { transform: 'translateY(0)' },
          ],
          { duration: 180 },
        );
      }}
    >
      <span className="library-sort-face" ref={face}>
        <Icon size={15} aria-hidden="true" />
        <span className="library-menu-label">{label}</span>
        <ChevronDown className="library-sort-chevron" size={14} aria-hidden="true" />
      </span>
    </button>
  );
});

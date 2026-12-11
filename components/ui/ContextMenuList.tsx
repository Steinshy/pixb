/**
 * Sections and items of the context menu
 */

'use client';

import { ContextMenuProps } from '@/types';

const getItemColorClasses = (variant?: string, disabled?: boolean) => {
  if (disabled) return 'opacity-40 cursor-not-allowed';
  switch (variant) {
    case 'danger':
      return 'cursor-pointer text-danger';
    case 'warning':
      return 'cursor-pointer text-warning';
    case 'primary':
      return 'cursor-pointer text-primary';
    default:
      return 'cursor-pointer text-foreground/80';
  }
};

type Props = Pick<ContextMenuProps, 'sections' | 'onClose'> & {
  focusedIndex: number;
  setFocusedIndex: (index: number) => void;
};

const ContextMenuList = ({ sections, focusedIndex, setFocusedIndex, onClose }: Props) => (
  <div className="min-w-45 bg-content1 border border-divider rounded-lg py-1" role="menu">
    {sections.map((section, sectionIndex) => {
      const sectionStartIndex = sections
        .slice(0, sectionIndex)
        .reduce((acc, s) => acc + s.items.length, 0);
      return (
        <div key={sectionIndex}>
          {sectionIndex > 0 && <div className="my-1 h-px bg-divider" role="separator" />}
          <div className="flex flex-col">
            {section.items.map((item, itemIndex) => {
              const globalIndex = sectionStartIndex + itemIndex;
              return (
                <button
                  key={itemIndex}
                  role="menuitem"
                  onFocus={() => setFocusedIndex(globalIndex)}
                  onClick={(e) => {
                    e.stopPropagation();
                    // Disabled buttons never dispatch click events.
                    onClose();
                    requestAnimationFrame(() => item.onClick());
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onMouseUp={(e) => e.stopPropagation()}
                  disabled={item.disabled}
                  className={`
                        w-full px-3 py-1.5 text-left text-sm
                        flex items-center gap-2.5 transition-colors duration-100
                        ${getItemColorClasses(item.variant, item.disabled)}
                        ${globalIndex === focusedIndex ? 'bg-content2' : ''}
                      `}
                >
                  {item.icon && (
                    <span className="shrink-0 w-4 h-4 [&>svg]:w-4 [&>svg]:h-4">{item.icon}</span>
                  )}
                  <span className="flex-1">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    })}
  </div>
);

export default ContextMenuList;

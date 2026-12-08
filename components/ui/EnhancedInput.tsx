/**
 * Enhanced Input component with context menu for text operations
 */

'use client';

// React
import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useCallback,
  useMemo,
  useEffect,
} from 'react';

// PixB UI
import { Input as HeroInput } from '@/components/ui/primitives';
import { useTranslations } from 'next-intl';

// Icons
import { Copy, Scissors, Clipboard, Eye, EyeOff, MousePointer, Shuffle, X } from 'lucide-react';

// Components
import ContextMenu from '@/components/ui/ContextMenu';
import PasswordStrengthIndicator from '@/components/ui/PasswordStrengthIndicator';

// Types
import { ContextMenuSection } from '@/types';
import { EnhancedInputProps } from '@/types';

// Utils
import { getInputClasses } from '@/lib/utils/styleUtils';
import { generatePassword } from '@/lib/utils/password';

const EnhancedInput = forwardRef<HTMLInputElement, EnhancedInputProps>(
  (
    {
      showContextMenu = true,
      showRevealToggle = false,
      confirmation = false,
      onRevealToggle,
      showPasswordStrength = false,
      showGenerateButton = false,
      onGenerate,
      passwordRules,
      className,
      type,
      endContent,
      onClear,
      isReadOnly,
      onChange,
      ...props
    },
    ref,
  ) => {
    const tc = useTranslations('common');
    const inputRef = useRef<HTMLInputElement>(null);
    const [contextMenu, setContextMenu] = useState({ isOpen: false, x: 0, y: 0 });
    const [isRevealed, setIsRevealed] = useState(false);
    const [passwordValue, setPasswordValue] = useState('');

    useImperativeHandle(ref, () => inputRef.current!);

    // Sync password value with input value from props (for Formik integration)
    useEffect(() => {
      if (type === 'password' && showPasswordStrength) {
        setPasswordValue((props.value as string) || '');
      }
    }, [props.value, type, showPasswordStrength]);

    const classNames = getInputClasses();

    // Default password rules matching generatePassword function
    const defaultPasswordRules = useMemo(
      () => ({
        uppercase: true,
        lowercase: true,
        number: true,
        special: true,
        minimum: 8,
        ...passwordRules,
      }),
      [passwordRules],
    );

    // Combined onChange handler that tracks password value and calls original onChange
    const handleChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        // Always track password value for password inputs when strength indicator is enabled
        if (type === 'password' && showPasswordStrength) {
          setPasswordValue(e.target.value);
        }
        onChange?.(e);
      },
      [onChange, type, showPasswordStrength],
    );

    // The input is always rendered, so its ref is attached before any handler runs.
    const getInput = () => inputRef.current as HTMLInputElement;

    // Formik reads changes from a change event on the input itself.
    const emitChange = useCallback(
      (input: HTMLInputElement) =>
        onChange?.({
          target: input,
          currentTarget: input,
          type: 'change',
          preventDefault: () => {},
          stopPropagation: () => {},
        } as React.ChangeEvent<HTMLInputElement>),
      [onChange],
    );

    // Handle password generation
    const handleGeneratePassword = useCallback(() => {
      if (onGenerate) {
        onGenerate();
        return;
      }
      // Default generation if no custom handler provided
      const input = getInput();
      input.value = generatePassword();
      setPasswordValue(input.value);
      emitChange(input);
    }, [onGenerate, emitChange]);

    const handleContextMenu = useCallback(
      (e: React.MouseEvent) => {
        if (!showContextMenu) return;

        e.preventDefault();
        e.stopPropagation();

        setContextMenu({
          isOpen: true,
          x: e.clientX,
          y: e.clientY,
        });
      },
      [showContextMenu],
    );

    const handleSelectAll = useCallback(() => {
      const input = getInput();
      input.focus();
      input.select();
    }, []);

    const selection = (input: HTMLInputElement) => {
      const start = input.selectionStart || 0;
      const end = input.selectionEnd || 0;
      return { start, end, text: input.value.substring(start, end) };
    };

    const handleCopy = useCallback(async () => {
      const { text } = selection(getInput());
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch (error) {
        console.warn('Copy failed:', error);
      }
    }, []);

    const handleCut = useCallback(async () => {
      const input = getInput();
      const { start, end, text } = selection(input);
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        input.value = input.value.substring(0, start) + input.value.substring(end);
        emitChange(input);
        input.setSelectionRange(start, start);
      } catch (error) {
        console.warn('Cut failed:', error);
      }
    }, [emitChange]);

    const handlePaste = useCallback(async () => {
      const input = getInput();
      input.focus();
      try {
        const text = await navigator.clipboard.readText();
        if (!text) return;
        const { start, end } = selection(input);
        input.value = input.value.substring(0, start) + text + input.value.substring(end);
        emitChange(input);
        input.setSelectionRange(start + text.length, start + text.length);
      } catch (error) {
        console.warn('Paste failed:', error);
      }
    }, [emitChange]);

    const handleRevealToggle = useCallback(() => {
      const newRevealed = !isRevealed;
      setIsRevealed(newRevealed);
      onRevealToggle?.(newRevealed);
    }, [isRevealed, onRevealToggle]);

    const contextMenuSections: ContextMenuSection[] = useMemo(() => {
      const sections: ContextMenuSection[] = [];

      // Text operations section
      const textOperations = [
        {
          label: tc('selectAll'),
          icon: <MousePointer size={16} />,
          onClick: handleSelectAll,
        },
        {
          label: tc('copy'),
          icon: <Copy size={16} />,
          onClick: handleCopy,
        },
      ];

      // Only add Cut and Paste for editable fields
      if (!isReadOnly) {
        textOperations.push(
          {
            label: tc('cut'),
            icon: <Scissors size={16} />,
            onClick: handleCut,
          },
          {
            label: tc('paste'),
            icon: <Clipboard size={16} />,
            onClick: handlePaste,
          },
        );
      }

      sections.push({
        items: textOperations,
      });

      // Reveal toggle section (only for password inputs)
      if (showRevealToggle && type === 'password') {
        sections.push({
          items: [
            {
              label: isRevealed ? tc('hide') : tc('reveal'),
              icon: isRevealed ? <EyeOff size={16} /> : <Eye size={16} />,
              onClick: handleRevealToggle,
            },
          ],
        });
      }

      return sections;
    }, [
      handleSelectAll,
      handleCopy,
      handleCut,
      handlePaste,
      showRevealToggle,
      type,
      isRevealed,
      handleRevealToggle,
      isReadOnly,
      tc,
    ]);

    // Determine the actual input type
    const actualType = useMemo(() => {
      if (type === 'password' && showRevealToggle && isRevealed) {
        return 'text';
      }
      return type;
    }, [type, showRevealToggle, isRevealed]);

    // Handle clear functionality with Formik integration
    const handleClear = useCallback(() => {
      const input = getInput();
      input.value = '';
      // Clear password value state if showing strength indicator
      if (type === 'password' && showPasswordStrength) setPasswordValue('');
      emitChange(input);
      // Call the original onClear handler (for URL params, etc.)
      onClear?.();
    }, [emitChange, onClear, type, showPasswordStrength]);

    // Destructure isClearable, size, and variant from props to prevent them from being passed to PixB UI
    const { isClearable, size, variant, ...heroInputProps } = props;

    // Map unsupported sizes to supported ones
    const mappedSize = size === 'xl' ? 'lg' : size === 'full' ? 'lg' : size;

    // Map unsupported variants to supported ones
    const mappedVariant =
      variant === 'default'
        ? 'flat'
        : variant === 'outline'
          ? 'bordered'
          : variant === 'filled'
            ? 'flat'
            : variant;

    return (
      <>
        <HeroInput
          ref={inputRef}
          radius="sm"
          size={mappedSize}
          variant={mappedVariant}
          classNames={classNames}
          className={`enhanced-input ${className || ''}`}
          type={actualType}
          onContextMenu={handleContextMenu}
          onChange={handleChange}
          labelPlacement="outside"
          endContent={
            <>
              <div className="flex items-center gap-2">
                {(showGenerateButton || onGenerate) && (
                  <button
                    type="button"
                    aria-label={tc('generate')}
                    onClick={handleGeneratePassword}
                    className="hover:cursor-pointer text-foreground/60 hover:text-foreground transition-colors"
                  >
                    <Shuffle size={16} />
                  </button>
                )}
                {showPasswordStrength && (
                  <PasswordStrengthIndicator
                    password={(props.value as string) || passwordValue}
                    passwordRules={defaultPasswordRules}
                  />
                )}
                {isClearable && (props.value as string) !== '' && (
                  <button
                    type="button"
                    aria-label={tc('clear')}
                    onClick={handleClear}
                    className="hover:cursor-pointer text-foreground/60 hover:text-foreground transition-colors"
                  >
                    <X size={16} />
                  </button>
                )}
                {showRevealToggle && type === 'password' && (
                  <button
                    type="button"
                    onClick={handleRevealToggle}
                    className="hover:cursor-pointer text-foreground/60 hover:text-foreground transition-colors"
                    aria-label={tc(
                      confirmation
                        ? isRevealed
                          ? 'hidePasswordConfirmation'
                          : 'showPasswordConfirmation'
                        : isRevealed
                          ? 'hidePassword'
                          : 'showPassword',
                    )}
                    aria-pressed={isRevealed}
                    aria-controls={props.id || props.name}
                  >
                    {isRevealed ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                )}
                {endContent}
              </div>
            </>
          }
          id={props['id'] || props['name']}
          {...heroInputProps}
        />

        {showContextMenu && (
          <ContextMenu
            sections={contextMenuSections}
            isOpen={contextMenu.isOpen}
            position={{ x: contextMenu.x, y: contextMenu.y }}
            onClose={() => setContextMenu({ ...contextMenu, isOpen: false })}
          />
        )}
      </>
    );
  },
);

EnhancedInput.displayName = 'EnhancedInput';

export default EnhancedInput;

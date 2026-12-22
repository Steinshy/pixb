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

// Icons

// Components
import ContextMenu from '@/components/ui/ContextMenu';
import EnhancedInputActions from '@/components/ui/EnhancedInputActions';
import { useInputContextMenu } from '@/components/ui/useInputContextMenu';

// Types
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
    const getInput = useCallback(() => inputRef.current as HTMLInputElement, []);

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
    }, [onGenerate, emitChange, getInput]);

    const handleContextMenu = useCallback(
      (e: React.MouseEvent) => {
        // A field switched off, by itself or by its form, must not be cut from or pasted into.
        if (!showContextMenu || inputRef.current?.matches(':disabled')) return;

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

    const handleRevealToggle = useCallback(() => {
      const newRevealed = !isRevealed;
      setIsRevealed(newRevealed);
      onRevealToggle?.(newRevealed);
    }, [isRevealed, onRevealToggle]);

    const contextMenuSections = useInputContextMenu({
      getInput,
      emitChange,
      isReadOnly,
      showRevealToggle,
      type,
      isRevealed,
      handleRevealToggle,
    });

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
    }, [emitChange, getInput, onClear, type, showPasswordStrength]);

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
            <EnhancedInputActions
              showGenerate={Boolean(showGenerateButton || onGenerate)}
              onGenerate={handleGeneratePassword}
              showStrength={showPasswordStrength}
              password={(props.value as string) || passwordValue}
              passwordRules={defaultPasswordRules}
              showClear={Boolean(isClearable) && (props.value as string) !== ''}
              onClear={handleClear}
              showReveal={showRevealToggle && type === 'password'}
              confirmation={confirmation}
              isRevealed={isRevealed}
              onRevealToggle={handleRevealToggle}
              controlsId={props.id || props.name}
              endContent={endContent}
            />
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

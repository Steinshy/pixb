/**
 * Trailing controls of EnhancedInput: generate, clear and reveal
 */

'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Eye, EyeOff, Shuffle, X } from 'lucide-react';
import { IconButton } from '@/components/ui/ShelfButtons';

type Props = {
  showGenerate: boolean;
  onGenerate: () => void;
  showClear: boolean;
  onClear: () => void;
  showReveal: boolean;
  confirmation: boolean;
  isRevealed: boolean;
  onRevealToggle: () => void;
  controlsId?: string;
  endContent?: ReactNode;
};

const EnhancedInputActions = ({
  showGenerate,
  onGenerate,
  showClear,
  onClear,
  showReveal,
  confirmation,
  isRevealed,
  onRevealToggle,
  controlsId,
  endContent,
}: Props) => {
  const tc = useTranslations('common');
  return (
    <div className="flex items-center gap-2">
      {showGenerate && (
        <IconButton
          aria-label={tc('generate')}
          onClick={onGenerate}
          className="auth-password-toggle"
        >
          <Shuffle size={16} />
        </IconButton>
      )}
      {showClear && (
        <IconButton aria-label={tc('clear')} onClick={onClear} className="auth-password-toggle">
          <X size={16} />
        </IconButton>
      )}
      {showReveal && (
        <IconButton
          onClick={onRevealToggle}
          className="auth-password-toggle"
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
          aria-controls={controlsId}
        >
          {isRevealed ? <EyeOff size={16} /> : <Eye size={16} />}
        </IconButton>
      )}
      {endContent}
    </div>
  );
};

export default EnhancedInputActions;

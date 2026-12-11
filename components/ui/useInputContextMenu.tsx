/**
 * Clipboard handlers and context menu sections for EnhancedInput
 */

'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Copy, Scissors, Clipboard, Eye, EyeOff, MousePointer } from 'lucide-react';
import { ContextMenuSection } from '@/types';

type Options = {
  getInput: () => HTMLInputElement;
  emitChange: (input: HTMLInputElement) => void;
  isReadOnly?: boolean;
  showRevealToggle: boolean;
  type?: string;
  isRevealed: boolean;
  handleRevealToggle: () => void;
};

const selection = (input: HTMLInputElement) => {
  const start = input.selectionStart || 0;
  const end = input.selectionEnd || 0;
  return { start, end, text: input.value.substring(start, end) };
};

export const useInputContextMenu = ({
  getInput,
  emitChange,
  isReadOnly,
  showRevealToggle,
  type,
  isRevealed,
  handleRevealToggle,
}: Options): ContextMenuSection[] => {
  const tc = useTranslations('common');

  const handleSelectAll = useCallback(() => {
    const input = getInput();
    input.focus();
    input.select();
  }, [getInput]);

  const handleCopy = useCallback(async () => {
    const { text } = selection(getInput());
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      console.warn('Copy failed:', error);
    }
  }, [getInput]);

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
  }, [getInput, emitChange]);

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
  }, [getInput, emitChange]);

  return useMemo(() => {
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
};

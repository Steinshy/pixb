'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, Link2, Link2Off, SlidersHorizontal } from 'lucide-react';
import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { IconButton } from '@/components/ui/ShelfButtons';

export function CollectionShareMenu({
  shared,
  busy,
  triggerRef,
  onCopy,
  onSettings,
  onStop,
}: {
  shared: boolean;
  busy: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onCopy: () => void;
  onSettings: () => void;
  onStop: () => void;
}) {
  const t = useTranslations('shelf');
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <IconButton
          ref={triggerRef}
          className="collection-share-trigger"
          aria-label={t('collectionShareActions')}
          aria-pressed={shared}
          data-shared={shared}
        >
          <Link2 size={15} aria-hidden="true" />
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="library-sort-menu collection-share-menu staggered-menu"
          align="end"
          sideOffset={8}
          collisionPadding={12}
        >
          <DropdownMenu.Item className="library-sort-option" disabled={busy} onSelect={onCopy}>
            <span className="menu-option-label">
              <Copy size={15} aria-hidden="true" />
              <span className="menu-option-text">{t('copyShareLink')}</span>
            </span>
          </DropdownMenu.Item>
          {shared && (
            <>
              <DropdownMenu.Item
                className="library-sort-option"
                disabled={busy}
                onSelect={onSettings}
              >
                <span className="menu-option-label">
                  <SlidersHorizontal size={15} aria-hidden="true" />
                  <span className="menu-option-text">{t('collectionSharingSettings')}</span>
                </span>
              </DropdownMenu.Item>
              <DropdownMenu.Item
                className="library-sort-option collection-share-menu-stop"
                disabled={busy}
                onSelect={onStop}
              >
                <span className="menu-option-label">
                  <Link2Off size={15} aria-hidden="true" />
                  <span className="menu-option-text">{t('collectionShareStop')}</span>
                </span>
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

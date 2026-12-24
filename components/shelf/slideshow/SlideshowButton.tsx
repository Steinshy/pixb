'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Play } from 'lucide-react';
import { ActionButton, IconButton } from '@/components/ui/ShelfButtons';
import { Slideshow } from './Slideshow';
import { isSlide, type SlideSource } from './useSlides';

export function SlideshowButton({
  source,
  iconOnly = false,
}: {
  source: SlideSource;
  /** Among other icon buttons. */
  iconOnly?: boolean;
}) {
  const t = useTranslations('shelf');
  const [open, setOpen] = useState(false);
  // With more to load, there may still be something to show.
  const disabled = !source.hasMore && !source.files.some(isSlide);
  const start = () => setOpen(true);
  return (
    <>
      {iconOnly ? (
        <IconButton aria-label={t('slideshow')} disabled={disabled} onClick={start}>
          <Play size={15} aria-hidden="true" />
        </IconButton>
      ) : (
        <ActionButton disabled={disabled} onClick={start}>
          <Play size={16} aria-hidden="true" />
          {t('slideshow')}
        </ActionButton>
      )}
      {open && <Slideshow source={source} onClose={() => setOpen(false)} />}
    </>
  );
}

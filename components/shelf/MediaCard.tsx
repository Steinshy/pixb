'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, Link2 } from 'lucide-react';
import type { MediaDisplayFile, TextMatch } from '@/types/library';
import { FileIcon, FileThumbnail } from './FilePreview';
import { TextExcerpt } from './TextExcerpt';

export function MediaCard({
  file,
  priority = false,
  shared = false,
  selected = false,
  textMatch,
  controls,
  openLabel,
  disabled,
  onOpen,
}: {
  file: MediaDisplayFile;
  priority?: boolean;
  shared?: boolean;
  selected?: boolean;
  /** Why a search found this document, when its name doesn't say. */
  textMatch?: TextMatch;
  controls?: ReactNode;
  /** What pressing the card does, when that isn't opening the file. */
  openLabel?: string;
  disabled?: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations('shelf');
  const statusId = `file-status-${file.id}`;
  const visual = file.kind === 'image' || file.kind === 'video';
  return (
    <article
      data-motion-key={file.id}
      data-shared={shared}
      data-excerpt={textMatch ? true : undefined}
      className={`picture ${visual ? '' : 'nonvisual-card'} ${selected ? 'selected-card' : ''}`}
    >
      <button
        className="picture-open"
        aria-label={openLabel ?? t('view', { name: file.name })}
        aria-describedby={statusId}
        disabled={disabled}
        onClick={onOpen}
      >
        <FileThumbnail file={file} priority={priority} />
        <span className="image-shade" />
        <span className="picture-caption" aria-hidden="true">
          {/* A video's picture could pass for a photo; drawn tiles already say what they are. */}
          {file.kind === 'video' && (
            <span className="file-kind-indicator" title={t(`type_${file.kind}`)}>
              <FileIcon kind={file.kind} size={14} />
            </span>
          )}
          <span className="picture-caption-name" title={file.name}>
            {file.name}
          </span>
          <span className="picture-caption-status" title={shared ? t('sharedFile') : undefined}>
            <span className="file-sharing-indicator" data-shared={shared}>
              <Link2 size={14} />
            </span>
            <ArrowUpRight className="picture-open-arrow" size={16} />
          </span>
          {textMatch && <TextExcerpt match={textMatch} />}
        </span>
      </button>
      {controls}
      <span className="sr-only" id={statusId}>
        {t(`type_${file.kind}`)}
        {shared && <> · {t('sharedFile')}</>}
        {textMatch && (
          <>
            {' '}
            · <TextExcerpt match={textMatch} />
          </>
        )}
      </span>
    </article>
  );
}

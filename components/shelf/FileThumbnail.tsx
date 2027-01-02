'use client';
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { File, FileAudio, FileText, Film, Image as ImageIcon } from 'lucide-react';
import { isText } from '@/lib/utils/mimeTypes';
import type { MediaDisplayFile } from '@/types/library';
import { FileArt } from './FileArt';
import { TextPage } from './TextPage';
export function FileIcon({ kind, size = 38 }: { kind: MediaDisplayFile['kind']; size?: number }) {
  const Icon =
    kind === 'audio'
      ? FileAudio
      : kind === 'video'
        ? Film
        : kind === 'document'
          ? FileText
          : kind === 'image'
            ? ImageIcon
            : File;
  return <Icon size={size} strokeWidth={1.2} />;
}
export function FileThumbnail({
  file,
  priority = false,
  compact = false,
}: {
  file: MediaDisplayFile;
  priority?: boolean;
  /** Too small to read a page: documents keep the drawn sheet. */
  compact?: boolean;
}) {
  const fallback = (
    <span className="file-placeholder">
      <FileArt
        audio={file.kind === 'audio'}
        type={file.name.split('.').pop()?.toUpperCase().slice(0, 10)}
      />
    </span>
  );
  const isDocument = file.kind === 'document';
  const text = isText(file.mime);
  if ((isDocument || text) && compact) return fallback;
  // Without permission to download, the original is closed to a visitor, so the tile can't read it.
  if (text && file.links.download)
    return (
      <TextPage
        key={file.links.original}
        src={file.links.original}
        start={file.textStart}
        fallback={fallback}
      />
    );
  return file.links.thumbnail ? (
    <PreviewThumbnail
      key={file.links.thumbnail}
      src={file.links.thumbnail}
      fallback={fallback}
      priority={priority}
      page={isDocument}
    />
  ) : (
    fallback
  );
}
export function PreviewThumbnail({
  src,
  fallback,
  priority = false,
  page = false,
}: {
  src: string;
  fallback: ReactNode;
  priority?: boolean;
  /** The picture is a document's first page. */
  page?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const indicator = !loaded && (
    <span className="thumbnail-loading" aria-hidden="true">
      <LoadingMark size={22} />
    </span>
  );
  useEffect(() => {
    if (image.current?.complete) {
      if (image.current.naturalWidth) setLoaded(true);
      else setFailed(true);
    }
  }, []);
  const picture = (
    <img
      ref={image}
      src={src}
      alt=""
      draggable={false}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      data-priority={priority || undefined}
      data-pending={(!priority && !loaded) || undefined}
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
    />
  );
  return failed ? (
    fallback
  ) : (
    <>
      {priority && indicator}
      {page ? (
        <span className="first-page">
          <span className="first-page-sheet">{picture}</span>
        </span>
      ) : (
        picture
      )}
      {!priority && indicator}
    </>
  );
}

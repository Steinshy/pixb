'use client';
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { File, FileAudio, FileText, Film, Image as ImageIcon } from 'lucide-react';
import type { MediaDisplayFile } from '@/types/library';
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
}: {
  file: MediaDisplayFile;
  priority?: boolean;
}) {
  const fallback = (
    <span className="file-placeholder">
      <FileIcon kind={file.kind} size={64} />
      <small>{file.name.split('.').pop()?.toUpperCase().slice(0, 10)}</small>
    </span>
  );
  return file.links.thumbnail ? (
    <PreviewThumbnail
      key={file.links.thumbnail}
      src={file.links.thumbnail}
      fallback={fallback}
      priority={priority}
    />
  ) : (
    fallback
  );
}
export function PreviewThumbnail({
  src,
  fallback,
  priority = false,
}: {
  src: string;
  fallback: ReactNode;
  priority?: boolean;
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
  return failed ? (
    fallback
  ) : (
    <>
      {priority && indicator}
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
      {!priority && indicator}
    </>
  );
}

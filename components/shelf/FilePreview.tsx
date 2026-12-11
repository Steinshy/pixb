'use client';
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { useTranslations } from 'next-intl';
import type { MediaDisplayFile } from '@/types/library';
import { FileIcon } from './FileThumbnail';

export { FileIcon, FileThumbnail, PreviewThumbnail } from './FileThumbnail';
export function FilePreview({
  file,
  onReady,
}: {
  file: MediaDisplayFile;
  onReady?: (dimensions?: { width: number; height: number }) => void;
}) {
  return (
    <FilePreviewContent
      key={`${file.id}:${file.links.original}:${file.links.preview}`}
      file={file}
      onReady={onReady}
    />
  );
}
function FilePreviewContent({
  file,
  onReady,
}: {
  file: MediaDisplayFile;
  onReady?: (dimensions?: { width: number; height: number }) => void;
}) {
  const t = useTranslations('shelf'),
    [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(
    ['image', 'video', 'audio'].includes(file.kind) || Boolean(file.links.preview),
  );
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const documentPreview = useRef<HTMLObjectElement>(null);
  const ready = useCallback(
    (dimensions?: { width: number; height: number }) => {
      setLoading(false);
      onReady?.(dimensions);
    },
    [onReady],
  );
  const fail = useCallback(() => {
    setFailed(true);
    ready();
  }, [ready]);
  useEffect(() => {
    const element = documentPreview.current;
    element?.addEventListener('error', fail);
    return () => element?.removeEventListener('error', fail);
  }, [fail]);
  useEffect(() => {
    // Cached media can finish before React attaches event handlers.
    if (image.current?.complete) {
      if (image.current.naturalWidth)
        ready({ width: image.current.naturalWidth, height: image.current.naturalHeight });
      else fail();
    } else if (video.current && video.current.readyState > 0) {
      onReady?.({ width: video.current.videoWidth, height: video.current.videoHeight });
      if (video.current.readyState >= 2) setLoading(false);
    } else if (audio.current && audio.current.readyState > 0) ready();
  }, [ready, fail, onReady]);
  return (
    <div className="file-preview" aria-busy={loading} data-loading={loading || undefined}>
      {loading && (
        <div className="media-loading" role="status" aria-label={t('loading')}>
          <LoadingMark size={32} />
        </div>
      )}
      {!failed && file.kind === 'image' ? (
        <img
          ref={image}
          src={file.links.original}
          alt={file.name}
          draggable={false}
          onLoad={(event) =>
            ready({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
          }
          onError={fail}
        />
      ) : !failed && file.kind === 'video' ? (
        <video
          ref={video}
          controls
          preload="metadata"
          playsInline
          poster={file.links.poster || undefined}
          src={file.links.original}
          onLoadedMetadata={(event) =>
            onReady?.({
              width: event.currentTarget.videoWidth,
              height: event.currentTarget.videoHeight,
            })
          }
          onLoadedData={() => setLoading(false)}
          onWaiting={() => setLoading(true)}
          onPlaying={() => setLoading(false)}
          onCanPlay={() => setLoading(false)}
          onError={fail}
        >
          {t('playbackFallback')}
        </video>
      ) : !failed && file.kind === 'audio' ? (
        <div className="audio-preview">
          <FileIcon kind="audio" size={55} />
          <audio
            ref={audio}
            controls
            preload="metadata"
            src={file.links.original}
            onLoadedMetadata={() => ready()}
            onWaiting={() => setLoading(true)}
            onPlaying={() => setLoading(false)}
            onCanPlay={() => setLoading(false)}
            onError={fail}
          >
            {t('playbackFallback')}
          </audio>
        </div>
      ) : file.links.preview && !failed ? (
        <div className="pdf-preview">
          <object
            ref={documentPreview}
            data={file.links.preview}
            type="application/pdf"
            aria-label={file.name}
            onLoad={() => ready()}
            onError={fail}
          >
            <p>{t('previewFallback')}</p>
          </object>
        </div>
      ) : (
        <div className="download-preview">
          <FileIcon kind={file.kind} size={55} />
          <p>{t('previewFallback')}</p>
        </div>
      )}
    </div>
  );
}

'use client';
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { useTranslations } from 'next-intl';
import { usePlayback } from '@/lib/hooks/usePlayback';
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
  // A video plays its playable copy (the preview) once made; until then the viewer says so.
  const videoSource = file.kind === 'video' ? (file.links.preview ?? file.links.original) : null;
  const playback = usePlayback(file.kind === 'video' ? file.links.preview : null);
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
  const waiting = playback.state === 'pending';
  const busy = loading && !waiting;
  return (
    <div className="file-preview" aria-busy={busy} data-loading={busy || undefined}>
      {busy && (
        <div className="media-loading" role="status" aria-label={t('loading')}>
          <LoadingMark size={32} />
        </div>
      )}
      {!failed && file.kind === 'image' ? (
        <img
          ref={image}
          src={file.links.preview ?? file.links.original}
          // A known size reserves the picture's shape while it loads, so the viewer settles once.
          width={file.dimensions?.width}
          height={file.dimensions?.height}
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
        playback.state === 'checking' ? null : waiting ? (
          <div className="download-preview playback-pending" role="status">
            <FileIcon kind="video" size={55} />
            <p>
              {playback.progress === null
                ? t('playbackPreparing')
                : t('playbackPreparingProgress', { percent: playback.progress })}
            </p>
            <progress
              max={100}
              value={playback.progress ?? 0}
              aria-label={t('playbackPreparing')}
            />
          </div>
        ) : (
          <video
            ref={video}
            controls
            preload="metadata"
            playsInline
            poster={file.links.poster || undefined}
            src={videoSource ?? undefined}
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
        )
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
          <p>
            {file.kind === 'video' || file.kind === 'audio'
              ? t('playbackFallback')
              : t('previewFallback')}
          </p>
        </div>
      )}
    </div>
  );
}

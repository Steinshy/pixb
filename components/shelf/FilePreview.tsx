'use client';
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { useTranslations } from 'next-intl';
import { usePlayback } from '@/lib/hooks/usePlayback';
import { textFormat } from '@/lib/utils/mimeTypes';
import type { MediaDisplayFile } from '@/types/library';
import { FileIcon } from './FileThumbnail';
import { AudioPlayer, VideoPlayer } from './player/MediaPlayer';
import { TextViewer } from './TextViewer';
import { LiveButton, LiveClip } from './viewer/LivePhoto';
import { useLivePhoto } from './viewer/useLivePhoto';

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
  const videoSource = file.links.preview ?? file.links.original;
  const playback = usePlayback(file.kind === 'video' ? file.links.preview : null);
  const live = useLivePhoto(file.links.live);
  const format = textFormat(file.mime);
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
      {/* Music shows it is loading on its own play button. */}
      {busy && file.kind !== 'audio' && (
        <div className="media-loading" role="status" aria-label={t('loading')}>
          <LoadingMark size={32} />
        </div>
      )}
      {!failed && file.kind === 'image' ? (
        <>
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
          <LiveClip live={live} />
          <LiveButton live={live} />
        </>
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
          <VideoPlayer
            media={video}
            name={file.name}
            poster={file.links.poster || undefined}
            src={videoSource}
            onLoadedMetadata={(event) =>
              onReady?.({
                width: event.currentTarget.videoWidth,
                height: event.currentTarget.videoHeight,
              })
            }
            onReady={() => setLoading(false)}
            onError={fail}
          >
            {t('playbackFallback')}
          </VideoPlayer>
        )
      ) : !failed && file.kind === 'audio' ? (
        <div className="audio-preview">
          <AudioPlayer
            media={audio}
            name={file.name}
            src={file.links.original}
            loading={loading}
            onLoadedMetadata={() => ready()}
            onReady={() => setLoading(false)}
            onError={fail}
          >
            {t('playbackFallback')}
          </AudioPlayer>
        </div>
      ) : file.links.preview && !failed && format ? (
        <TextViewer
          src={file.links.preview}
          name={file.name}
          format={format}
          onReady={ready}
          onError={fail}
        />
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

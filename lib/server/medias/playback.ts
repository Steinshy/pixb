import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { toSdrFilter, type VideoColor } from '@/lib/server/medias/hdr';
import { resolveFfmpegBinaryPath, runFfprobe } from '@/lib/server/medias/storage';
import { getMediaDerivativePath } from '@/lib/server/storagePaths';
import { assertStorageCapacity } from '@/lib/server/storageStatus';

// Playable copies: an H.264/AAC MP4 next to a video browsers can't play as it is (HEVC from
// iPhones, HDR, 10-bit, odd containers). The original is never touched and stays the download.

type ProbeStream = VideoColor & {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  disposition?: { attached_pic?: number };
};
export type VideoProbe = { streams?: ProbeStream[]; format?: { duration?: string } };

// What every current browser plays without help, Safari on iPhone included, per container. Video
// must also be 8-bit 4:2:0 SDR: 10-bit and 4:2:2 decode in few browsers, and HDR shows washed out.
// AV1 is left out: Safari decodes it only on the newest Apple chips.
const PLAYABLE: Record<string, { video: Set<string>; audio: Set<string> }> = {
  'video/mp4': { video: new Set(['h264']), audio: new Set(['aac', 'mp3']) },
  'video/webm': { video: new Set(['vp8', 'vp9']), audio: new Set(['opus', 'vorbis']) },
};
const PLAYABLE_PIXELS = new Set(['yuv420p', 'yuvj420p']);
// Largest picture browsers decode reliably: 4096×2304, H.264 level 5.2. 8K plays almost nowhere.
const PLAYABLE_AREA = 4096 * 2304;
// The copy is an H.264/AAC MP4: streams already in those codecs are carried unchanged.
const MP4 = PLAYABLE['video/mp4'];

export type PlaybackPlan = {
  video: 'copy' | 'encode';
  audio: 'copy' | 'encode' | 'none';
  /** Filters that turn an HDR picture into SDR; null when it already is. */
  toSdr: string | null;
};

/** How to make the playable copy; null when browsers play the original as it is. */
export function planPlayback(mime: string, probe: VideoProbe): PlaybackPlan | null {
  const streams = probe.streams ?? [];
  // Cover art in a video file is a still "video" stream; the real picture is the first other one.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!video) return null;
  const audio = streams.find((s) => s.codec_type === 'audio');
  const toSdr = toSdrFilter(video);
  const plainPicture =
    PLAYABLE_PIXELS.has(video.pix_fmt ?? '') &&
    !toSdr &&
    (video.width ?? 0) * (video.height ?? 0) <= PLAYABLE_AREA;
  const videoCodec = video.codec_name ?? '';
  const audioCodec = audio?.codec_name ?? '';
  const container = PLAYABLE[mime];
  if (
    container &&
    plainPicture &&
    container.video.has(videoCodec) &&
    (!audio || container.audio.has(audioCodec))
  )
    return null;
  return {
    video: plainPicture && MP4.video.has(videoCodec) ? 'copy' : 'encode',
    audio: !audio ? 'none' : MP4.audio.has(audioCodec) ? 'copy' : 'encode',
    toSdr,
  };
}

// Long edge of the copy: 1080p, landscape or portrait. Kept even, as 4:2:0 H.264 requires.
const PLAYBACK_EDGE = 1920;
const SCALE_FILTER =
  `scale=w='if(gte(iw,ih),trunc(min(${PLAYBACK_EDGE},iw)/2)*2,-2)'` +
  `:h='if(gte(iw,ih),-2,trunc(min(${PLAYBACK_EDGE},ih)/2)*2)'`;

/** FFmpeg arguments that write the copy described by `plan` to `target`. */
export function playbackArgs(source: string, target: string, plan: PlaybackPlan): string[] {
  const video =
    plan.video === 'copy'
      ? ['-c:v', 'copy']
      : [
          '-vf',
          `${SCALE_FILTER},${plan.toSdr ?? 'format=yuv420p'}`,
          // veryfast at CRF 23: good-looking 1080p at a pace a NAS CPU keeps up with.
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '23',
          '-profile:v',
          'high',
        ];
  const audio =
    plan.audio === 'none'
      ? ['-an']
      : plan.audio === 'copy'
        ? ['-c:a', 'copy']
        : ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'];
  return [
    '-nostdin',
    '-v',
    'error',
    '-nostats',
    '-progress',
    'pipe:1',
    '-y',
    '-protocol_whitelist',
    'file',
    '-i',
    source,
    '-map',
    '0:V:0',
    '-map',
    '0:a:0?',
    '-sn',
    '-dn',
    '-map_chapters',
    '-1',
    // A camera's timecode would come back as a data track of its own.
    '-write_tmcd',
    '0',
    ...video,
    ...audio,
    // The index goes first, so playback starts before the whole file has loaded.
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    target,
  ];
}

export function getMediaPlaybackPath(storagePath: string): string {
  return getMediaDerivativePath(storagePath, 'playback');
}

/** The playable copy when one has been made; null means the original is what plays. */
export async function findPlaybackCopy(storagePath: string): Promise<string | null> {
  const copy = getMediaPlaybackPath(storagePath);
  const info = await stat(copy).catch(() => null);
  return info?.isFile() && info.size > 0 ? copy : null;
}

// A transcode has no fixed length, so a stuck one is told apart by FFmpeg no longer advancing.
const STALL_MS = 2 * 60_000;

export type PlaybackWork = { signal?: AbortSignal; onProgress?: (percent: number) => void };

async function runTranscode(
  args: string[],
  durationSeconds: number,
  { signal, onProgress }: PlaybackWork,
): Promise<void> {
  const ffmpeg = await resolveFfmpegBinaryPath();
  if (!ffmpeg) throw new Error('ffmpeg binary is not available; set FFMPEG_PATH or install ffmpeg');
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let stderr = '';
    let pending = '';
    let advancedAt = Date.now();
    let position = -1;
    let stopped: Error | undefined;
    let settled = false;
    const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    // Settles only once FFmpeg has exited, so the partial file is no longer held open when the
    // caller removes it.
    const stop = (error: Error) => {
      stopped ??= error;
      proc.kill('SIGKILL');
    };
    const abort = () => stop(new Error('Playable copy stopped'));
    const watchdog = setInterval(() => {
      if (Date.now() - advancedAt > STALL_MS) stop(new Error('ffmpeg stopped making progress'));
    }, 10_000);
    watchdog.unref?.();
    signal?.addEventListener('abort', abort, { once: true });
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearInterval(watchdog);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    }
    proc.stdout?.on('data', (chunk: Buffer | string) => {
      pending += chunk.toString();
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        const match = /^out_time_us=(\d+)/.exec(line.trim());
        if (!match) continue;
        const seconds = Number(match[1]) / 1e6;
        if (seconds <= position) continue;
        position = seconds;
        advancedAt = Date.now();
        if (durationSeconds > 0)
          onProgress?.(Math.min(99, Math.floor((seconds / durationSeconds) * 100)));
      }
    });
    proc.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + chunk.toString()).slice(-4096);
    });
    proc.on('error', (error) => finish(error));
    proc.on('close', (code) => {
      if (stopped) return finish(stopped);
      if (code === 0) return finish();
      const message = stderr.trim();
      finish(
        new Error(`ffmpeg exited with code ${code}${message ? `: ${message.slice(-400)}` : ''}`),
      );
    });
  });
}

async function probeVideo(storagePath: string): Promise<VideoProbe | null> {
  const output = await runFfprobe(storagePath, [
    '-show_entries',
    'stream=codec_type,codec_name,pix_fmt,color_transfer,width,height:stream_disposition=attached_pic:stream_side_data=dv_profile:format=duration',
    '-of',
    'json',
  ]);
  return output ? (JSON.parse(output) as VideoProbe) : null;
}

/**
 * Whether a stored video needs a playable copy. Asked before queueing one, since a video with a
 * queued copy waits for it in the viewer. One that can't be read is left to play as it is.
 */
export async function needsPlaybackCopy(storagePath: string, mimeType: string): Promise<boolean> {
  if (!mimeType.startsWith('video/')) return false;
  const probe = await probeVideo(storagePath).catch(() => null);
  return probe !== null && planPlayback(mimeType, probe) !== null;
}

/**
 * Makes the playable copy of a stored video, or removes a stale one when the original plays as it
 * is. Throws when the video can't be read or converted; the original is left untouched either way.
 */
export async function createPlaybackCopy(
  storagePath: string,
  mimeType: string,
  work: PlaybackWork = {},
): Promise<void> {
  const probe = await probeVideo(storagePath);
  if (!probe) throw new Error('ffprobe could not read the video');
  const plan = planPlayback(mimeType, probe);
  const target = getMediaPlaybackPath(storagePath);
  if (!plan) {
    await rm(target, { force: true });
    return;
  }
  await assertStorageCapacity(path.dirname(storagePath));
  const dir = path.dirname(target);
  await mkdir(dir, { recursive: true });
  // A server that died mid-encode left its partial file behind; this run replaces it.
  const partial = `.encode-${path.parse(target).name}-`;
  for (const name of await readdir(dir))
    if (name.startsWith(partial)) await rm(path.join(dir, name), { force: true });
  const temp = path.join(dir, `${partial}${randomBytes(8).toString('hex')}.mp4`);
  const duration = Number(probe.format?.duration) || 0;
  try {
    try {
      await runTranscode(playbackArgs(storagePath, temp, plan), duration, work);
    } catch (error) {
      // Sound in a codec this FFmpeg can't decode (rare game, broadcast or archival formats): the
      // copy is made without it rather than not at all. Only for the sound's own codec, so a
      // problem with the picture is never hidden.
      const audioCodec = probe.streams?.find((s) => s.codec_type === 'audio')?.codec_name;
      const message = error instanceof Error ? error.message : '';
      if (
        plan.audio !== 'encode' ||
        !audioCodec ||
        !message.includes(`no decoder found for: ${audioCodec}`) ||
        work.signal?.aborted
      )
        throw error;
      await runTranscode(
        playbackArgs(storagePath, temp, { ...plan, audio: 'none' }),
        duration,
        work,
      );
    }
    await rename(temp, target);
    work.onProgress?.(100);
  } finally {
    await rm(temp, { force: true });
  }
}

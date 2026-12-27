import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeChild = EventEmitter & {
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill: ReturnType<typeof vi.fn>;
};
// A stand-in FFmpeg: each test scripts what the process prints and how it ends.
const ffmpeg = vi.hoisted(() => ({
  path: '/opt/pixb-media/bin/ffmpeg' as string | null,
  probe: null as string | null,
  run: (_child: FakeChild, _args: string[]) => {},
}));
const spawnMock = vi.hoisted(() =>
  vi.fn((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: vi.fn(() => setImmediate(() => child.emit('close', null))),
    }) as FakeChild;
    setImmediate(() => ffmpeg.run(child, args));
    return child;
  }),
);
vi.mock('node:child_process', () => ({ spawn: spawnMock }));
vi.mock('@/lib/server/storageStatus', () => ({ assertStorageCapacity: vi.fn() }));
vi.mock('@/lib/server/medias/storage', () => ({
  resolveFfmpegBinaryPath: async () => ffmpeg.path,
  runFfprobe: vi.fn(async () => ffmpeg.probe),
}));

import { toSdrFilter } from '@/lib/server/medias/hdr';
import {
  createPlaybackCopy,
  findPlaybackCopy,
  needsPlaybackCopy,
  planPlayback,
  playbackArgs,
  type VideoProbe,
} from '@/lib/server/medias/playback';
import { runFfprobe } from '@/lib/server/medias/storage';

const stream = (codec_type: string, codec_name: string, extra: object = {}) => ({
  codec_type,
  codec_name,
  ...extra,
});
const h264 = stream('video', 'h264', { pix_fmt: 'yuv420p', color_transfer: 'bt709' });
const iphoneHevc = stream('video', 'hevc', {
  pix_fmt: 'yuv420p10le',
  color_transfer: 'arib-std-b67',
});
const aac = stream('audio', 'aac');
const HDR = expect.stringMatching(/^zscale=t=linear:npl=203,.*tonemap=tonemap=mobius/);
const DOLBY_5 = expect.stringMatching(/mergeplanes=.*colorchannelmixer=.*tonemap=tonemap=mobius/);

describe('which videos get a playable copy', () => {
  it.each<[string, string, VideoProbe]>([
    ['an H.264/AAC MP4', 'video/mp4', { streams: [h264, aac] }],
    [
      'a VP9/Opus WebM',
      'video/webm',
      { streams: [stream('video', 'vp9', { pix_fmt: 'yuv420p' }), stream('audio', 'opus')] },
    ],
    [
      'an MP4 whose first video stream is its cover art',
      'video/mp4',
      {
        streams: [
          stream('video', 'mjpeg', { pix_fmt: 'yuvj444p', disposition: { attached_pic: 1 } }),
          h264,
          aac,
        ],
      },
    ],
    ['a silent H.264 MP4', 'video/mp4', { streams: [h264] }],
    [
      'portrait 4K H.264 from a phone',
      'video/mp4',
      { streams: [{ ...h264, width: 2160, height: 3840 }, aac] },
    ],
    ['a file without a picture', 'video/mp4', { streams: [aac] }],
    ['a file FFmpeg finds nothing in', 'video/mp4', {}],
  ])('plays %s as it is', (_case, mime, probe) => {
    expect(planPlayback(mime, probe)).toBeNull();
  });

  it.each<[string, string, VideoProbe, object]>([
    [
      'an iPhone HEVC HDR clip',
      'video/quicktime',
      { streams: [iphoneHevc, aac] },
      { video: 'encode', audio: 'copy', toSdr: HDR },
    ],
    [
      'an H.264 QuickTime file, by changing only its container',
      'video/quicktime',
      { streams: [h264, aac] },
      { video: 'copy', audio: 'copy', toSdr: null },
    ],
    [
      'a Matroska file with AC-3 sound, re-encoding only the sound',
      'video/x-matroska',
      { streams: [h264, stream('audio', 'ac3')] },
      { video: 'copy', audio: 'encode', toSdr: null },
    ],
    [
      '10-bit H.264, which few browsers decode',
      'video/mp4',
      { streams: [{ ...h264, pix_fmt: 'yuv420p10le' }] },
      { video: 'encode', audio: 'none', toSdr: null },
    ],
    [
      'PQ HDR in an MP4, which would show washed out',
      'video/mp4',
      { streams: [{ ...h264, color_transfer: 'smpte2084' }, aac] },
      { video: 'encode', audio: 'copy', toSdr: HDR },
    ],
    [
      'VP8/Vorbis outside WebM, which MP4 cannot carry',
      'video/x-matroska',
      { streams: [stream('video', 'vp8', { pix_fmt: 'yuv420p' }), stream('audio', 'vorbis')] },
      { video: 'encode', audio: 'encode', toSdr: null },
    ],
    [
      'a Dolby Vision profile 5 film, whose color tags say nothing',
      'video/mp4',
      {
        streams: [
          stream('video', 'hevc', { pix_fmt: 'yuv420p10le', side_data_list: [{ dv_profile: 5 }] }),
          aac,
        ],
      },
      { video: 'encode', audio: 'copy', toSdr: DOLBY_5 },
    ],
    [
      'an iPhone Dolby Vision clip (profile 8), as the HLG video it also is',
      'video/quicktime',
      { streams: [{ ...iphoneHevc, side_data_list: [{ dv_profile: 8 }] }, aac] },
      { video: 'encode', audio: 'copy', toSdr: HDR },
    ],
    [
      '8K H.264, which almost no browser decodes',
      'video/mp4',
      { streams: [{ ...h264, width: 7680, height: 4320 }, aac] },
      { video: 'encode', audio: 'copy', toSdr: null },
    ],
    [
      'AV1, which Safari decodes only on the newest Apple chips',
      'video/mp4',
      { streams: [stream('video', 'av1', { pix_fmt: 'yuv420p' }), aac] },
      { video: 'encode', audio: 'copy', toSdr: null },
    ],
    [
      'VP9 outside WebM, re-encoded since the copy is H.264',
      'video/x-matroska',
      { streams: [stream('video', 'vp9', { pix_fmt: 'yuv420p' }), stream('audio', 'opus')] },
      { video: 'encode', audio: 'encode', toSdr: null },
    ],
    [
      'a WebM with AAC sound, which WebM players do not expect',
      'video/webm',
      { streams: [stream('video', 'vp9', { pix_fmt: 'yuv420p' }), aac] },
      { video: 'encode', audio: 'copy', toSdr: null },
    ],
    [
      'a picture whose codec FFmpeg does not know',
      'video/mp4',
      { streams: [{ codec_type: 'video' }] },
      { video: 'encode', audio: 'none', toSdr: null },
    ],
  ])('copies %s', (_case, mime, probe, plan) => {
    expect(planPlayback(mime, probe)).toEqual(plan);
  });
});

describe('the FFmpeg command for a copy', () => {
  it('encodes 1080p H.264 with the HDR tonemap, keeps the sound and starts fast', () => {
    const args = playbackArgs('/in.mov', '/out.mp4', {
      video: 'encode',
      audio: 'copy',
      toSdr: toSdrFilter({ color_transfer: 'smpte2084' }),
    });
    const filter = args[args.indexOf('-vf') + 1];
    expect(filter).toMatch(/^scale=w='if\(gte\(iw,ih\),trunc\(min\(1920,iw\)\/2\)\*2,-2\)'/);
    expect(filter).toMatch(/,zscale=t=linear:npl=203,.*,format=yuv420p$/);
    expect(args.join(' ')).toContain('-c:v libx264 -preset veryfast -crf 23 -profile:v high');
    expect(args.join(' ')).toContain('-c:a copy');
    expect(args.join(' ')).toContain('-map 0:V:0 -map 0:a:0?');
    expect(args.join(' ')).toContain('-protocol_whitelist file -i /in.mov');
    expect(args.join(' ')).toContain('-movflags +faststart -f mp4 /out.mp4');
    expect(args.at(-1)).toBe('/out.mp4');
  });

  it('keeps SDR video 8-bit and only rewraps streams that already play', () => {
    const encode = playbackArgs('/in', '/out', { video: 'encode', audio: 'none', toSdr: null });
    expect(encode[encode.indexOf('-vf') + 1]).toMatch(/,format=yuv420p$/);
    expect(encode).toContain('-an');
    const remux = playbackArgs('/in', '/out', { video: 'copy', audio: 'encode', toSdr: null });
    expect(remux).not.toContain('-vf');
    expect(remux.join(' ')).toContain('-c:v copy');
    expect(remux.join(' ')).toContain('-c:a aac -b:a 160k -ac 2');
  });
});

describe('asking whether a stored video needs a copy', () => {
  const ask = (mime: string, probe: object | string | null) => {
    ffmpeg.probe = probe && typeof probe !== 'string' ? JSON.stringify(probe) : (probe as string);
    return needsPlaybackCopy('/storage/clip', mime);
  };
  it('says yes only when browsers cannot play it as it is', async () => {
    expect(await ask('video/mp4', { streams: [h264, aac] })).toBe(false);
    expect(await ask('video/mp4', { streams: [iphoneHevc, aac] })).toBe(true);
  });
  it.each([
    ['cannot be probed', null],
    ['answers nonsense', '{'],
  ])('leaves a video that %s to play as it is', async (_case, probe) => {
    expect(await ask('video/mp4', probe)).toBe(false);
  });
  it('never probes a file that is no video', async () => {
    vi.mocked(runFfprobe).mockClear();
    expect(await ask('image/heic', { streams: [iphoneHevc] })).toBe(false);
    expect(runFfprobe).not.toHaveBeenCalled();
  });
});

describe('making the copy', () => {
  let dir: string;
  let original: string;
  const copy = () => path.join(dir, 'playback', 'clip.mp4');
  const leftovers = async () =>
    (await readdir(path.join(dir, 'playback')).catch(() => [])).filter((n) => n !== 'clip.mp4');
  const writeTarget = (args: string[]) => writeFile(args.at(-1) as string, 'mp4-bytes');

  beforeEach(async () => {
    vi.clearAllMocks();
    dir = await mkdtemp(path.join(os.tmpdir(), 'pixb-playback-'));
    original = path.join(dir, 'clip.mov');
    await writeFile(original, 'original-bytes');
    ffmpeg.path = '/opt/pixb-media/bin/ffmpeg';
    ffmpeg.probe = JSON.stringify({ streams: [iphoneHevc, aac], format: { duration: '10.0' } });
    ffmpeg.run = (child, args) => void writeTarget(args).then(() => child.emit('close', 0));
  });
  afterEach(async () => {
    vi.useRealTimers();
    if (!path.basename(dir).startsWith('pixb-playback-')) throw new Error('Unsafe cleanup');
    await rm(dir, { recursive: true, force: true });
  });

  it('writes the copy beside the original, reporting progress as FFmpeg advances', async () => {
    ffmpeg.run = (child, args) => {
      // Progress arrives in arbitrary chunks, lines split across them.
      child.stdout.emit('data', 'frame=10\nout_time_us=25000');
      child.stdout.emit('data', '00\nprogress=continue\nout_time_us=1000000\n');
      child.stdout.emit('data', 'out_time_us=5000000\nprogress=end\n');
      void writeTarget(args).then(() => child.emit('close', 0));
    };
    const progress: number[] = [];
    await createPlaybackCopy(original, 'video/quicktime', {
      onProgress: (percent) => progress.push(percent),
    });
    // 2.5 s, then a stale 1 s (ignored), then 5 s of a 10 s clip; 100 once the copy is in place.
    expect(progress).toEqual([25, 50, 100]);
    expect(await readFile(copy(), 'utf8')).toBe('mp4-bytes');
    expect(await readFile(original, 'utf8')).toBe('original-bytes');
    expect(await findPlaybackCopy(original)).toBe(copy());
    expect(await leftovers()).toEqual([]);
    const [command, args] = spawnMock.mock.calls[0];
    expect(command).toBe('/opt/pixb-media/bin/ffmpeg');
    expect(args[args.indexOf('-vf') + 1]).toContain('tonemap=tonemap=mobius');
    expect(path.basename(path.dirname(args.at(-1) as string))).toBe('playback');
  });

  it('clears the partial file of a run that died, but not one another video is writing', async () => {
    const dirOfCopies = path.dirname(copy());
    await mkdir(dirOfCopies, { recursive: true });
    await writeFile(path.join(dirOfCopies, '.encode-clip-dead.mp4'), 'partial');
    await writeFile(path.join(dirOfCopies, '.encode-other-live.mp4'), 'partial');
    await createPlaybackCopy(original, 'video/quicktime');
    expect(await leftovers()).toEqual(['.encode-other-live.mp4']);
  });

  it('makes no copy for a video that plays as it is, and removes a stale one', async () => {
    ffmpeg.probe = JSON.stringify({ streams: [h264, aac], format: { duration: '3' } });
    await mkdir(path.dirname(copy()), { recursive: true });
    await writeFile(copy(), 'stale');
    await createPlaybackCopy(original, 'video/mp4');
    expect(spawnMock).not.toHaveBeenCalled();
    expect(await findPlaybackCopy(original)).toBeNull();
  });

  it('fails without touching anything when the video cannot be probed', async () => {
    ffmpeg.probe = null;
    await expect(createPlaybackCopy(original, 'video/quicktime')).rejects.toThrow(
      'ffprobe could not read the video',
    );
    expect(runFfprobe).toHaveBeenCalledWith(original, expect.arrayContaining(['-of', 'json']));
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('fails when there is no FFmpeg at all', async () => {
    ffmpeg.path = null;
    await expect(createPlaybackCopy(original, 'video/quicktime')).rejects.toThrow(
      'ffmpeg binary is not available',
    );
  });

  describe('sound this FFmpeg cannot decode', () => {
    const missing = (codec: string) => (child: FakeChild) => {
      child.stderr.emit(
        'data',
        `[aist#0:1/${codec}] Decoding requested, but no decoder found for: ${codec}\n`,
      );
      child.stderr.emit('data', 'Error opening output files: Decoder not found\n');
      child.emit('close', 1);
    };
    const withSound = (codec: string) =>
      JSON.stringify({ streams: [iphoneHevc, stream('audio', codec)], format: { duration: '4' } });

    it('makes the copy without sound instead of not at all', async () => {
      ffmpeg.probe = withSound('wavpack');
      let runs = 0;
      ffmpeg.run = (child, args) => {
        if (runs++ === 0) return missing('wavpack')(child);
        void writeTarget(args).then(() => child.emit('close', 0));
      };
      await createPlaybackCopy(original, 'video/x-matroska');
      expect(spawnMock).toHaveBeenCalledTimes(2);
      const [first, second] = spawnMock.mock.calls.map(([, args]) => args.join(' '));
      expect(first).toContain('-c:a aac');
      expect(second).toContain('-an');
      expect(second).not.toContain('-c:a');
      expect(await findPlaybackCopy(original)).toBe(copy());
      expect(await leftovers()).toEqual([]);
    });

    it('still fails when the missing decoder is the picture’s', async () => {
      ffmpeg.probe = withSound('wavpack');
      ffmpeg.run = missing('hevc');
      await expect(createPlaybackCopy(original, 'video/quicktime')).rejects.toThrow(
        'no decoder found for: hevc',
      );
      expect(spawnMock).toHaveBeenCalledOnce();
      expect(await findPlaybackCopy(original)).toBeNull();
    });

    it('does not try again once stopped', async () => {
      const controller = new AbortController();
      ffmpeg.probe = withSound('wavpack');
      ffmpeg.run = (child) => {
        controller.abort();
        missing('wavpack')(child);
      };
      await expect(
        createPlaybackCopy(original, 'video/quicktime', { signal: controller.signal }),
      ).rejects.toThrow();
      expect(spawnMock).toHaveBeenCalledOnce();
    });
  });

  it('keeps FFmpeg’s own error and leaves no partial copy behind', async () => {
    ffmpeg.run = (child, args) =>
      void writeFile(args.at(-1) as string, 'half').then(() => {
        child.stderr.emit('data', 'Error while decoding stream #0:0');
        child.emit('close', 1);
      });
    await expect(createPlaybackCopy(original, 'video/quicktime')).rejects.toThrow(
      'ffmpeg exited with code 1: Error while decoding stream #0:0',
    );
    expect(await findPlaybackCopy(original)).toBeNull();
    expect(await leftovers()).toEqual([]);
    expect(await readFile(original, 'utf8')).toBe('original-bytes');
  });

  it('fails when FFmpeg cannot start, or ends without a word', async () => {
    ffmpeg.run = (child) => child.emit('error', new Error('spawn EACCES'));
    await expect(createPlaybackCopy(original, 'video/quicktime')).rejects.toThrow('spawn EACCES');
    ffmpeg.run = (child) => child.emit('close', 137);
    await expect(createPlaybackCopy(original, 'video/quicktime')).rejects.toThrow(
      /^ffmpeg exited with code 137$/,
    );
    expect(await leftovers()).toEqual([]);
  });

  it('reports only the end of a copy whose length is unknown', async () => {
    ffmpeg.probe = JSON.stringify({ streams: [iphoneHevc, aac] });
    ffmpeg.run = (child, args) => {
      child.stdout.emit('data', 'out_time_us=5000000\n');
      void writeTarget(args).then(() => child.emit('close', 0));
    };
    const onProgress = vi.fn();
    await createPlaybackCopy(original, 'video/quicktime', { onProgress });
    expect(onProgress.mock.calls).toEqual([[100]]);
  });

  it('stops FFmpeg at once when asked to, leaving no partial copy', async () => {
    const controller = new AbortController();
    ffmpeg.run = (_child, args) =>
      void writeFile(args.at(-1) as string, 'half').then(() => controller.abort());
    await expect(
      createPlaybackCopy(original, 'video/quicktime', { signal: controller.signal }),
    ).rejects.toThrow('Playable copy stopped');
    const child = spawnMock.mock.results[0].value as FakeChild;
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(await findPlaybackCopy(original)).toBeNull();
    expect(await leftovers()).toEqual([]);
  });

  it('does not start once already stopped', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      createPlaybackCopy(original, 'video/quicktime', { signal: controller.signal }),
    ).rejects.toThrow();
    expect(spawnMock).not.toHaveBeenCalled();
    ffmpeg.probe = JSON.stringify({ streams: [iphoneHevc, stream('audio', 'wavpack')] });
    await expect(
      createPlaybackCopy(original, 'video/quicktime', { signal: AbortSignal.abort('shutdown') }),
    ).rejects.toBe('shutdown');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('gives up on an FFmpeg that stops advancing for two minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let child: FakeChild | undefined;
    ffmpeg.run = (started) => {
      child = started;
      started.stdout.emit('data', 'out_time_us=1000000\n');
    };
    const result = createPlaybackCopy(original, 'video/quicktime');
    const failed = expect(result).rejects.toThrow('ffmpeg stopped making progress');
    await vi.waitFor(() => expect(child).toBeDefined());
    // Still printing, but never past the same point.
    child?.stdout.emit('data', 'out_time_us=1000000\n');
    await vi.advanceTimersByTimeAsync(130_000);
    await failed;
    expect(child?.kill).toHaveBeenCalledWith('SIGKILL');
    expect(await leftovers()).toEqual([]);
  });
});

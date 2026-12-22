// Capability self-check for PixB's FFmpeg build. A missing feature must fail loudly here (image
// build, CI) instead of showing up later as silently missing thumbnails or playback renditions.
// Usage: node docker/media-tools.js [path/to/ffmpeg]   (ffprobe is expected next to it)
const { spawnSync } = require('node:child_process');
const path = require('node:path');

// Each entry is used by a PixB feature; keep in step with docker/build-video-tools.sh.
const REQUIRED = {
  // Video posters and decoded stills: the common camera and web codecs. AV1 comes from dav1d.
  // Sound for playable copies: phone, camera and web audio (the build drops the rest).
  decoders: [
    'hevc',
    'h264',
    'prores',
    'vp8',
    'vp9',
    'libdav1d',
    'mjpeg',
    'png',
    'aac',
    'alac',
    'apac',
    'ac3',
    'eac3',
    'mp3float',
    'opus',
    'vorbis',
    'flac',
    'pcm_s16le',
    'amrnb',
    'dvaudio',
    'adpcm_ima_qt',
  ],
  // HEIF/HEIC stills are read by the mov demuxer; mpegts covers camcorder files.
  demuxers: ['mov,mp4,m4a,3gp,3g2,mj2', 'matroska,webm', 'mpegts', 'image2'],
  // PNG frames for Sharp; H.264 + AAC for browser playback.
  encoders: ['png', 'libx264', 'aac'],
  muxers: ['image2', 'mp4'],
  // Resize, HEIF tile-grid join, color tags, HDR tonemapping, Dolby Vision colors, audio resampling, and the
  // rotation/crop filters the CLI inserts on its own.
  // Files only, plus the pipe a playable-copy encode reports its progress through.
  protocols: ['file', 'pipe'],
  filters: [
    'scale',
    'setsar',
    'xstack',
    'setparams',
    'zscale',
    'tonemap',
    'mergeplanes',
    'colorchannelmixer',
    'aresample',
    'transpose',
    'hflip',
    'vflip',
    'crop',
    'format',
  ],
};

// Hardening the build must keep: no network, no devices.
const REQUIRED_CONFIGURE = ['--disable-network', '--disable-avdevice', '--enable-gpl'];

/** Names from an `ffmpeg -encoders/-decoders/-muxers/-demuxers/-filters` listing. */
function parseList(output) {
  const lines = output.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*-{2,}\s*$/.test(line));
  return new Set(
    lines
      .slice(start + 1)
      .map((line) => line.trim().split(/\s+/)[1])
      .filter(Boolean),
  );
}

/** Output protocols from an `ffmpeg -protocols` listing (names under "Output:"). */
function parseProtocols(output) {
  const lines = output.split(/\r?\n/).map((line) => line.trim());
  const start = lines.indexOf('Output:');
  return new Set(start < 0 ? [] : lines.slice(start + 1).filter(Boolean));
}

/** Every required feature absent from the given listings, as `kind:name`. */
function missingFeatures(listings, buildconf) {
  const missing = [];
  for (const [kind, names] of Object.entries(REQUIRED)) {
    const available = listings[kind] ?? new Set();
    for (const name of names) if (!available.has(name)) missing.push(`${kind}:${name}`);
  }
  for (const flag of REQUIRED_CONFIGURE) {
    if (!buildconf.includes(flag)) missing.push(`configure:${flag}`);
  }
  return missing;
}

function run(binary, args) {
  const result = spawnSync(binary, ['-hide_banner', ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 4 * 1024 ** 2,
  });
  if (result.status !== 0) {
    const detail = result.error?.message || result.stderr?.trim() || `signal ${result.signal}`;
    throw new Error(`${path.basename(binary)} ${args.join(' ')} failed: ${detail}`);
  }
  return result.stdout;
}

function checkMediaTools(ffmpeg) {
  const ffprobe = path.join(path.dirname(ffmpeg), `ffprobe${path.extname(ffmpeg)}`);
  run(ffprobe, ['-version']);
  const listings = {};
  for (const kind of Object.keys(REQUIRED)) {
    const parse = kind === 'protocols' ? parseProtocols : parseList;
    listings[kind] = parse(run(ffmpeg, [`-${kind}`]));
  }
  return missingFeatures(listings, run(ffmpeg, ['-buildconf']));
}

if (require.main === module) {
  const ffmpeg = process.argv[2] || process.env.FFMPEG_PATH || '/opt/pixb-media/bin/ffmpeg';
  try {
    const missing = checkMediaTools(ffmpeg);
    if (missing.length) {
      console.error(`FFmpeg build is missing required features: ${missing.join(', ')}`);
      process.exit(1);
    }
    console.log('FFmpeg build has every required feature.');
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { REQUIRED, parseList, parseProtocols, missingFeatures, checkMediaTools };

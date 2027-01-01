import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Where `npm run media-tools:build` puts this machine's ffmpeg/ffprobe (ignored by git). */
export function mediaToolsDir() {
  return resolve('.local/tools', `${process.platform}-${process.arch}`);
}

/** The locally built ffmpeg when present, else ffmpeg-static (fewer features than production). */
export function localFfmpegPath() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const built = resolve(mediaToolsDir(), 'bin', exe);
  return existsSync(built) ? built : resolve('node_modules/ffmpeg-static', exe);
}
